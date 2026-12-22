DO $$
BEGIN
    IF current_database() <> 'helpdesk_analytics' THEN
        RAISE EXCEPTION 'Apply this migration in helpdesk_analytics';
    END IF;
END;
$$;

ALTER TABLE analytics.support_daily_metrics
    ALTER COLUMN open_tickets DROP NOT NULL,
    ALTER COLUMN open_tickets DROP DEFAULT,
    ALTER COLUMN critical_tickets DROP NOT NULL,
    ALTER COLUMN critical_tickets DROP DEFAULT;

ALTER TABLE analytics.support_agent_metrics
    ALTER COLUMN active_tickets DROP NOT NULL,
    ALTER COLUMN active_tickets DROP DEFAULT;
