import os
from contextlib import closing
from datetime import datetime, timezone

from airflow.providers.postgres.hooks.postgres import PostgresHook
from airflow.sdk import DAG, task

alert_email = os.getenv("HELPDESK_DQ_ALERT_EMAIL", "").strip()

with DAG(
    dag_id="helpdesk_freshness",
    description="Контроль свежести аналитики HelpDesk",
    schedule="*/30 * * * *",
    start_date=datetime(2026, 1, 1, tzinfo=timezone.utc),
    catchup=False,
    max_active_runs=1,
    tags=["analytics"],
    default_args={"email": alert_email or None, "email_on_failure": bool(alert_email)},
):
    @task
    def check_watermark():
        hook = PostgresHook(postgres_conn_id="helpdesk_analytics")
        with closing(hook.get_conn()) as conn, conn.cursor() as cursor:
            cursor.execute("""
                SELECT loaded_through, loaded_through < now() - interval '2 hours'
                FROM analytics.etl_watermark
                WHERE pipeline = 'helpdesk'
            """)
            row = cursor.fetchone()

        if row is None or row[0] is None:
            raise ValueError("HelpDesk: отсутствует отметка успешной загрузки")
        if row[1]:
            raise ValueError(f"HelpDesk: последняя загрузка старше двух часов ({row[0].isoformat()})")

    check_watermark()
