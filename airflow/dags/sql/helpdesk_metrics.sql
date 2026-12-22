WITH daily AS (
    SELECT (day AT TIME ZONE 'UTC')::date AS date,
           count(*) FILTER (WHERE kind = 'created') AS created,
           count(*) FILTER (WHERE kind = 'resolved') AS resolved,
           count(*) FILTER (WHERE kind = 'closed') AS closed,
           avg(duration) FILTER (WHERE kind = 'resolved') AS avg_duration,
           percentile_cont(0.5) WITHIN GROUP (ORDER BY duration::double precision)
               FILTER (WHERE kind = 'resolved') AS median_duration
    FROM (
        SELECT source_created_at AS day, 'created' AS kind, NULL::numeric AS duration
        FROM analytics.fact_tickets
        UNION ALL
        SELECT e.created_at, 'resolved', extract(epoch FROM e.created_at - t.source_created_at)
        FROM analytics.fact_ticket_events e
        JOIN analytics.fact_tickets t USING (ticket_id)
        WHERE e.event_type = 'TICKET_RESOLVED'
        UNION ALL
        SELECT closed_at, 'closed', NULL::numeric FROM analytics.fact_tickets
        WHERE closed_at IS NOT NULL
    ) AS events
    GROUP BY 1
), queue AS (
    SELECT count(*) AS open_count,
           count(*) FILTER (WHERE priority = 'CRITICAL') AS critical_count
    FROM analytics.fact_tickets
    WHERE status IN ('NEW', 'IN_PROGRESS', 'WAITING_FOR_USER')
)
INSERT INTO analytics.support_daily_metrics (
    date, tickets_created, tickets_resolved, tickets_closed,
    open_tickets, critical_tickets, avg_resolution_time_seconds,
    median_resolution_time_seconds, calculated_at
)
SELECT d.full_date, coalesce(created, 0), coalesce(resolved, 0), coalesce(closed, 0),
       CASE WHEN d.full_date = %(day)s THEN q.open_count ELSE previous.open_tickets END,
       CASE WHEN d.full_date = %(day)s THEN q.critical_count ELSE previous.critical_tickets END,
       avg_duration, median_duration, now()
FROM analytics.dim_date d
CROSS JOIN queue q
LEFT JOIN daily ON daily.date = d.full_date
LEFT JOIN analytics.support_daily_metrics previous ON previous.date = d.full_date
WHERE d.full_date = %(day)s OR daily.date IS NOT NULL OR previous.date IS NOT NULL
ON CONFLICT (date) DO UPDATE SET
    tickets_created = EXCLUDED.tickets_created,
    tickets_resolved = EXCLUDED.tickets_resolved,
    tickets_closed = EXCLUDED.tickets_closed,
    open_tickets = EXCLUDED.open_tickets,
    critical_tickets = EXCLUDED.critical_tickets,
    avg_resolution_time_seconds = EXCLUDED.avg_resolution_time_seconds,
    median_resolution_time_seconds = EXCLUDED.median_resolution_time_seconds,
    calculated_at = EXCLUDED.calculated_at;

WITH resolved AS (
    SELECT (e.created_at AT TIME ZONE 'UTC')::date AS date, e.changed_by AS agent,
           count(*) AS total,
           avg(extract(epoch FROM e.created_at - t.source_created_at)) AS duration
    FROM analytics.fact_ticket_events e
    JOIN analytics.fact_tickets t USING (ticket_id)
    WHERE e.event_type = 'TICKET_RESOLVED' AND e.changed_by IS NOT NULL
    GROUP BY 1, 2
), active AS (
    SELECT assignee_id AS agent, count(*) AS total
    FROM analytics.fact_tickets
    WHERE status IN ('NEW', 'IN_PROGRESS', 'WAITING_FOR_USER') AND assignee_id IS NOT NULL
    GROUP BY 1
), keys AS (
    SELECT date, agent FROM resolved
    UNION SELECT date, agent FROM helpdesk_assignments
    UNION SELECT %(day)s, user_id FROM analytics.dim_user
        WHERE enabled AND role IN ('SUPPORT', 'ADMIN')
    UNION SELECT %(day)s, agent FROM active
    UNION SELECT date, support_agent_id FROM analytics.support_agent_metrics
)
INSERT INTO analytics.support_agent_metrics (
    date, support_agent_id, assigned_count, resolved_count,
    avg_resolution_time_seconds, active_tickets, calculated_at
)
SELECT k.date, k.agent, coalesce(a.total, 0), coalesce(r.total, 0), r.duration,
       CASE WHEN k.date = %(day)s THEN coalesce(q.total, 0) ELSE previous.active_tickets END,
       now()
FROM keys k
JOIN analytics.dim_support_agent staff ON staff.user_id = k.agent
LEFT JOIN resolved r ON r.date = k.date AND r.agent = k.agent
LEFT JOIN helpdesk_assignments a ON a.date = k.date AND a.agent = k.agent
LEFT JOIN active q ON q.agent = k.agent
LEFT JOIN analytics.support_agent_metrics previous
    ON previous.date = k.date AND previous.support_agent_id = k.agent
ON CONFLICT (date, support_agent_id) DO UPDATE SET
    assigned_count = EXCLUDED.assigned_count,
    resolved_count = EXCLUDED.resolved_count,
    avg_resolution_time_seconds = EXCLUDED.avg_resolution_time_seconds,
    active_tickets = EXCLUDED.active_tickets,
    calculated_at = EXCLUDED.calculated_at;
