import os
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

import psycopg2
from airflow.models.dagbag import DagBag
from testcontainers.postgres import PostgresContainer

ROOT = Path(__file__).resolve().parents[2]


class PipelineTest(unittest.TestCase):
    def test_load_metrics_and_rollback(self):
        with patch.dict(os.environ, {"HELPDESK_DQ_ALERT_EMAIL": "dq@example.test"}):
            bag = DagBag(str(ROOT / "airflow/dags"), include_examples=False)
        self.assertEqual(bag.import_errors, {})
        dag = bag.dags["helpdesk_initial_load"]
        self.assertEqual(dag.max_active_runs, 1)
        task = dag.get_task("load_analytics")
        self.assertTrue(task.email_on_failure)
        self.assertIn("dq@example.test", task.email)

        with PostgresContainer("postgres:16-alpine", dbname="helpdesk") as postgres:
            def connect(db):
                return psycopg2.connect(
                    host=postgres.get_container_host_ip(), port=postgres.get_exposed_port(5432),
                    user=postgres.username, password=postgres.password, dbname=db,
                )

            def sql(db, statement):
                with closing(connect(db)) as conn, conn, conn.cursor() as cursor:
                    cursor.execute(statement)
                    return cursor.fetchall() if cursor.description else None

            source, target = "helpdesk", "helpdesk_analytics"
            with closing(connect(source)) as conn:
                conn.autocommit = True
                with conn.cursor() as cursor:
                    cursor.execute("CREATE DATABASE helpdesk_analytics")

            for db, directory in [
                (source, "backend/src/main/resources/db/migration"),
                (target, "analytics/migrations"),
            ]:
                for migration in sorted((ROOT / directory).glob("V*.sql")):
                    sql(db, migration.read_text())

            freshness = bag.dags["helpdesk_freshness"].get_task("check_watermark")
            self.assertTrue(freshness.email_on_failure)

            context = {"dag_run": SimpleNamespace(conf={})}

            def hook(postgres_conn_id):
                db = {"helpdesk_operational": source, "helpdesk_analytics": target}[postgres_conn_id]
                return SimpleNamespace(get_conn=lambda: connect(db))

            def load(**conf):
                context["dag_run"].conf = conf
                task.python_callable()

            sql(source, """
                INSERT INTO users (email, password_hash, display_name, role)
                VALUES ('user@example.test', 'fixture', 'User', 'USER'),
                       ('a@example.test', 'fixture', 'Agent A', 'SUPPORT'),
                       ('b@example.test', 'fixture', 'Agent B', 'SUPPORT'),
                       ('idle@example.test', 'fixture', 'Idle Agent', 'SUPPORT'),
                       ('analyst@example.test', 'fixture', 'Analyst', 'ANALYST');

                INSERT INTO tickets (author_id, assignee_id, category_id, title, description,
                                     status, created_at, resolved_at, closed_at)
                SELECT u.id, b.id, c.id, 'Control ticket', 'Fixture', 'CLOSED',
                       '2026-01-02 10:00+00', '2026-01-02 11:00+00', '2026-01-02 11:10+00'
                FROM users u, users b, categories c
                WHERE u.email = 'user@example.test' AND b.email = 'b@example.test'
                  AND c.code = 'OTHER';

                INSERT INTO ticket_history (ticket_id, changed_by, event_type, new_value, created_at)
                SELECT t.id, u.id, e.event_type,
                       CASE WHEN e.event_type = 'ASSIGNEE_CHANGED' THEN u.id::text END,
                       e.created_at::timestamptz
                FROM tickets t CROSS JOIN (VALUES
                    ('a@example.test', 'ASSIGNEE_CHANGED', '2026-01-02 10:05+00'),
                    ('a@example.test', 'TICKET_RESOLVED',   '2026-01-02 10:30+00'),
                    ('a@example.test', 'TICKET_REOPENED',   '2026-01-02 10:40+00'),
                    ('b@example.test', 'ASSIGNEE_CHANGED', '2026-01-02 10:45+00'),
                    ('b@example.test', 'TICKET_RESOLVED',   '2026-01-02 11:00+00')
                ) AS e(email, event_type, created_at)
                JOIN users u ON u.email = e.email;
            """)

            def check_freshness():
                with patch.dict(freshness.python_callable.__globals__, {"PostgresHook": hook}):
                    freshness.python_callable()

            with self.assertRaisesRegex(ValueError, "отсутствует отметка"):
                check_freshness()

            with patch.dict(task.python_callable.__globals__, {
                "PostgresHook": hook, "get_current_context": lambda: context,
            }):
                load()
                self.assertEqual(sql(target, "SELECT role FROM analytics.dim_user WHERE display_name = 'Analyst'"), [("ANALYST",)])
                self.assertEqual(sql(target, "SELECT ticket_number FROM analytics.fact_tickets"), sql(source, "SELECT number FROM public.tickets"))
                sql(target, "UPDATE analytics.fact_tickets SET ticket_number = NULL")
                sql(source, "UPDATE public.tickets SET updated_at = '2026-01-02 12:00+00'")
                load()
                self.assertEqual(sql(target, "SELECT ticket_number FROM analytics.fact_tickets"), sql(source, "SELECT number FROM public.tickets"))
                check_freshness()
                self.assertEqual(sql(target, """
                    SELECT tickets_created, tickets_resolved, tickets_closed,
                           avg_resolution_time_seconds, median_resolution_time_seconds,
                           open_tickets, critical_tickets
                    FROM analytics.support_daily_metrics WHERE date = '2026-01-02'
                """), [(1, 2, 1, 2700, 2700, None, None)])
                self.assertEqual(sql(target, """
                    SELECT u.display_name, m.assigned_count, m.resolved_count,
                           m.avg_resolution_time_seconds, m.active_tickets
                    FROM analytics.support_agent_metrics m
                    JOIN analytics.dim_support_agent u ON u.user_id = m.support_agent_id
                    WHERE m.date = '2026-01-02' ORDER BY u.display_name
                """), [("Agent A", 1, 1, 1800, None), ("Agent B", 1, 1, 3600, None)])
                self.assertEqual(sql(target, """
                    SELECT open_tickets, critical_tickets FROM analytics.support_daily_metrics
                    WHERE date = (SELECT (loaded_through AT TIME ZONE 'UTC')::date
                                  FROM analytics.etl_watermark WHERE pipeline = 'helpdesk')
                """), [(0, 0)])

                self.assertEqual(sql(target, """
                    SELECT m.assigned_count, m.resolved_count, m.active_tickets
                    FROM analytics.support_agent_metrics m
                    JOIN analytics.dim_support_agent u ON u.user_id = m.support_agent_id
                    WHERE u.display_name = 'Idle Agent'
                      AND m.date = (SELECT (loaded_through AT TIME ZONE 'UTC')::date
                                    FROM analytics.etl_watermark WHERE pipeline = 'helpdesk')
                """), [(0, 0, 0)])

                load()
                self.assertEqual(sql(target, "SELECT count(*) FROM analytics.fact_ticket_events"), [(5,)])
                sql(source, """
                    UPDATE users SET role = 'USER', updated_at = clock_timestamp()
                    WHERE email = 'idle@example.test';
                    UPDATE categories SET name = 'Updated category', updated_at = clock_timestamp()
                    WHERE code = 'OTHER';
                """)
                load()
                self.assertEqual(sql(target, "SELECT role FROM analytics.dim_user WHERE display_name = 'Idle Agent'"), [("USER",)])
                self.assertEqual(sql(target, "SELECT name FROM analytics.dim_category WHERE code = 'OTHER'"), [("Updated category",)])

                sql(source, "UPDATE tickets SET priority = 'HIGH', updated_at = clock_timestamp()")
                load()
                self.assertEqual(sql(target, "SELECT priority FROM analytics.fact_tickets"), [("HIGH",)])

                def snapshot():
                    tables = ("fact_tickets", "support_daily_metrics",
                              "support_agent_metrics", "etl_watermark")
                    return [sql(target, f"SELECT * FROM analytics.{table} ORDER BY 1, 2")
                            for table in tables]

                before = snapshot()
                sql(source, """
                    UPDATE tickets SET priority = 'CRITICAL', updated_at = clock_timestamp();
                    INSERT INTO comments (ticket_id, author_id, text, created_at)
                    SELECT id, author_id, 'Historical comment', '2026-01-02 10:15+00'
                    FROM tickets;
                """)
                with self.assertRaisesRegex(ValueError, "comments: источник=1, аналитика=0"):
                    load()
                self.assertEqual(snapshot(), before)

                load(full_reload=True)
                self.assertEqual(sql(target, "SELECT count(*) FROM analytics.fact_ticket_comments"), [(1,)])
                self.assertEqual(sql(target, "SELECT priority FROM analytics.fact_tickets"), [("CRITICAL",)])

                sql(target, "UPDATE analytics.etl_watermark SET loaded_through = now() - interval '3 hours'")
                with self.assertRaisesRegex(ValueError, "старше двух часов"):
                    check_freshness()
