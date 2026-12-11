PRAGMA foreign_keys = ON;

-- 1. Complete existing tables without deleting their current fields or data.
ALTER TABLE leads ADD COLUMN last_scored_at TEXT;
ALTER TABLE leads ADD COLUMN time_to_close_days INTEGER;
ALTER TABLE leads ADD COLUMN external_url TEXT;

ALTER TABLE lead_events ADD COLUMN event_data TEXT;

ALTER TABLE scoring_feedback ADD COLUMN false_positive INTEGER DEFAULT 0;
ALTER TABLE scoring_feedback ADD COLUMN false_negative INTEGER DEFAULT 0;
ALTER TABLE scoring_feedback ADD COLUMN feedback_notes TEXT;

-- 2. Scoring configuration.
CREATE TABLE IF NOT EXISTS scoring_rules (
    id TEXT PRIMARY KEY,
    category TEXT NOT NULL,
    name TEXT NOT NULL,
    pattern TEXT NOT NULL,
    score_impact INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER DEFAULT 1,
    priority INTEGER DEFAULT 0,
    metadata TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_scoring_rules_category
ON scoring_rules(category);

-- 3. Connector configuration.
CREATE TABLE IF NOT EXISTS connector_configs (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    connector_type TEXT NOT NULL,
    config TEXT DEFAULT '{}',
    is_active INTEGER DEFAULT 0,
    last_sync_at TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

-- 4. Ingestion logs and schedules.
CREATE TABLE IF NOT EXISTS ingestion_logs (
    id TEXT PRIMARY KEY,
    connector TEXT NOT NULL,
    source TEXT NOT NULL,
    fetched INTEGER DEFAULT 0,
    created INTEGER DEFAULT 0,
    duplicates INTEGER DEFAULT 0,
    hot_count INTEGER DEFAULT 0,
    errors TEXT,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS scheduled_ingestions (
    id TEXT PRIMARY KEY,
    connector_type TEXT NOT NULL,
    connector_name TEXT NOT NULL,
    config TEXT DEFAULT '{}',
    schedule_cron TEXT DEFAULT '0 */30 * * * *',
    is_active INTEGER DEFAULT 1,
    last_run_at TEXT,
    next_run_at TEXT,
    last_result TEXT,
    health_status TEXT DEFAULT 'unknown',
    webhook_url TEXT,
    webhook_secret TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ingestion_logs_created
ON ingestion_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_scheduled_connector
ON scheduled_ingestions(connector_type);

-- 5. Connector health.
CREATE TABLE IF NOT EXISTS connector_health_logs (
    id TEXT PRIMARY KEY,
    connector_id TEXT,
    status TEXT NOT NULL,
    response_time_ms INTEGER,
    error_message TEXT,
    checked_at TEXT DEFAULT (datetime('now')),
    FOREIGN KEY (connector_id)
        REFERENCES scheduled_ingestions(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_connector_health_connector
ON connector_health_logs(connector_id);

CREATE INDEX IF NOT EXISTS idx_connector_health_checked
ON connector_health_logs(checked_at DESC);

-- 6. Scheduler jobs and execution history.
CREATE TABLE IF NOT EXISTS scheduler_jobs (
    id TEXT PRIMARY KEY,
    connector_id TEXT NOT NULL UNIQUE,
    connector_name TEXT NOT NULL,
    connector_type TEXT NOT NULL,
    schedule_cron TEXT NOT NULL DEFAULT '0 */30 * * * *',
    is_enabled INTEGER DEFAULT 1,
    max_retries INTEGER DEFAULT 3,
    retry_delay_seconds INTEGER DEFAULT 60,
    timeout_seconds INTEGER DEFAULT 300,
    last_execution_id TEXT,
    last_run_at TEXT,
    next_run_at TEXT,
    last_status TEXT DEFAULT 'pending',
    consecutive_failures INTEGER DEFAULT 0,
    total_runs INTEGER DEFAULT 0,
    total_successes INTEGER DEFAULT 0,
    total_failures INTEGER DEFAULT 0,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS execution_history (
    id TEXT PRIMARY KEY,
    job_id TEXT,
    connector_id TEXT NOT NULL,
    connector_name TEXT NOT NULL,
    connector_type TEXT NOT NULL,
    status TEXT NOT NULL
        CHECK (status IN ('running','completed','failed','timeout','retrying')),
    started_at TEXT DEFAULT (datetime('now')),
    completed_at TEXT,
    duration_ms INTEGER,
    leads_fetched INTEGER DEFAULT 0,
    leads_created INTEGER DEFAULT 0,
    leads_duplicates INTEGER DEFAULT 0,
    leads_invalid INTEGER DEFAULT 0,
    hot_leads_detected INTEGER DEFAULT 0,
    retries_attempted INTEGER DEFAULT 0,
    error_message TEXT,
    error_stack TEXT,
    metadata TEXT DEFAULT '{}',
    FOREIGN KEY (job_id) REFERENCES scheduler_jobs(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_scheduler_jobs_next_run
ON scheduler_jobs(next_run_at) WHERE is_enabled = 1;

CREATE INDEX IF NOT EXISTS idx_execution_history_started
ON execution_history(started_at DESC);

CREATE INDEX IF NOT EXISTS idx_execution_history_connector
ON execution_history(connector_id);

-- 7. System health and error logs.
CREATE TABLE IF NOT EXISTS system_health (
    id TEXT PRIMARY KEY,
    component TEXT NOT NULL UNIQUE,
    status TEXT NOT NULL
        CHECK (status IN ('healthy','degraded','down','unknown')),
    last_check TEXT DEFAULT (datetime('now')),
    last_success TEXT,
    last_failure TEXT,
    uptime_seconds INTEGER DEFAULT 0,
    total_checks INTEGER DEFAULT 0,
    successful_checks INTEGER DEFAULT 0,
    failed_checks INTEGER DEFAULT 0,
    response_time_ms INTEGER,
    error_message TEXT,
    metadata TEXT DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS error_logs (
    id TEXT PRIMARY KEY,
    component TEXT NOT NULL,
    severity TEXT NOT NULL
        CHECK (severity IN ('debug','info','warning','error','critical')),
    message TEXT NOT NULL,
    stack_trace TEXT,
    context TEXT DEFAULT '{}',
    resolved INTEGER DEFAULT 0,
    resolved_at TEXT,
    resolved_by TEXT,
    created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_error_logs_created
ON error_logs(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_error_logs_component
ON error_logs(component);

-- 8. Production hardening: locks and execution queue.
CREATE TABLE IF NOT EXISTS job_locks (
    id TEXT PRIMARY KEY,
    connector_id TEXT NOT NULL UNIQUE,
    execution_id TEXT,
    locked_at TEXT DEFAULT (datetime('now')),
    locked_by TEXT DEFAULT 'scheduler',
    expires_at TEXT NOT NULL,
    is_active INTEGER DEFAULT 1,
    metadata TEXT DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS execution_queue (
    id TEXT PRIMARY KEY,
    connector_id TEXT NOT NULL,
    connector_name TEXT NOT NULL,
    connector_type TEXT NOT NULL,
    priority INTEGER DEFAULT 5,
    status TEXT NOT NULL
        CHECK (status IN ('pending','running','completed','failed','cancelled')),
    scheduled_for TEXT DEFAULT (datetime('now')),
    started_at TEXT,
    completed_at TEXT,
    retry_count INTEGER DEFAULT 0,
    max_retries INTEGER DEFAULT 3,
    error_type TEXT,
    error_message TEXT,
    is_transient_error INTEGER,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_job_locks_connector
ON job_locks(connector_id) WHERE is_active = 1;

CREATE INDEX IF NOT EXISTS idx_job_locks_expires
ON job_locks(expires_at) WHERE is_active = 1;

CREATE INDEX IF NOT EXISTS idx_execution_queue_status
ON execution_queue(status, scheduled_for);

CREATE INDEX IF NOT EXISTS idx_execution_queue_priority
ON execution_queue(priority, scheduled_for);

-- 9. System metrics.
CREATE TABLE IF NOT EXISTS system_metrics (
    id TEXT PRIMARY KEY,
    metric_name TEXT NOT NULL,
    metric_value REAL NOT NULL,
    granularity TEXT NOT NULL
        CHECK (granularity IN ('minute','hour','day')),
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    connector_type TEXT,
    metadata TEXT DEFAULT '{}',
    created_at TEXT DEFAULT (datetime('now')),
    UNIQUE(metric_name, granularity, period_start, connector_type)
);

CREATE INDEX IF NOT EXISTS idx_system_metrics_period
ON system_metrics(granularity, period_start);

CREATE INDEX IF NOT EXISTS idx_system_metrics_name
ON system_metrics(metric_name, period_start);

-- 10. Error classifications.
CREATE TABLE IF NOT EXISTS error_classifications (
    id TEXT PRIMARY KEY,
    error_pattern TEXT NOT NULL,
    error_type TEXT NOT NULL
        CHECK (error_type IN (
            'transient','permanent','configuration',
            'rate_limit','network','timeout','unknown'
        )),
    severity INTEGER DEFAULT 3,
    recovery_strategy TEXT,
    recovery_action TEXT,
    retry_allowed INTEGER DEFAULT 1,
    retry_delay_seconds INTEGER DEFAULT 60,
    max_retries INTEGER DEFAULT 3,
    created_at TEXT DEFAULT (datetime('now'))
);

-- 11. Default scoring rules.
INSERT INTO scoring_rules
(id, category, name, pattern, score_impact, priority, metadata)
VALUES
('seed-urgency-01','urgency','Urgent keyword: urgente','urgente',25,100,'{"match_type":"keyword"}'),
('seed-urgency-02','urgency','Urgent keyword: urgent','urgent',25,100,'{"match_type":"keyword"}'),
('seed-urgency-03','urgency','Urgent keyword: ASAP','asap',20,100,'{"match_type":"keyword"}'),
('seed-urgency-04','urgency','Urgent keyword: immediately','inmediatamente',20,100,'{"match_type":"keyword"}'),
('seed-urgency-05','urgency','Urgent keyword: now','ahora',15,100,'{"match_type":"keyword"}'),
('seed-urgency-06','urgency','Time frame: today','hoy',15,90,'{"match_type":"keyword"}'),
('seed-urgency-07','urgency','Time frame: tomorrow','mañana',12,90,'{"match_type":"keyword"}'),
('seed-urgency-08','urgency','Time frame: this week','esta semana',10,90,'{"match_type":"keyword"}'),
('seed-urgency-09','urgency','Problem: flood','inunda',30,95,'{"match_type":"keyword"}'),
('seed-urgency-10','urgency','Problem: leak','fuga',25,95,'{"match_type":"keyword"}'),
('seed-urgency-11','urgency','Problem: broken','roto',20,95,'{"match_type":"keyword"}'),
('seed-intent-01','intent','Budget mentioned','presupuesto',10,80,'{"match_type":"keyword"}'),
('seed-intent-02','intent','Budget mentioned','budget',10,80,'{"match_type":"keyword"}'),
('seed-intent-03','intent','Looking for','busco',5,70,'{"match_type":"keyword"}'),
('seed-intent-04','intent','Need quotes','cotización',10,80,'{"match_type":"keyword"}'),
('seed-intent-05','intent','Decision maker: we need','necesitamos',8,75,'{"match_type":"keyword"}'),
('seed-intent-06','intent','Ready to proceed','proceder',15,85,'{"match_type":"keyword"}'),
('seed-intent-07','intent','Timeframe: next month','próximo mes',8,70,'{"match_type":"keyword"}'),
('seed-service-01','service','High value: renovation','renovación',15,60,'{"match_type":"service_type"}'),
('seed-service-02','service','High value: construction','construcción',20,60,'{"match_type":"service_type"}'),
('seed-service-03','service','High value: solar','solar',18,60,'{"match_type":"service_type"}'),
('seed-service-04','service','Medium value: heating','calefacción',12,60,'{"match_type":"service_type"}'),
('seed-service-05','service','Medium value: bathroom','baño',10,60,'{"match_type":"service_type"}'),
('seed-service-06','service','Medium value: kitchen','cocina',10,60,'{"match_type":"service_type"}'),
('seed-service-07','service','Low value: cleaning','limpieza',3,60,'{"match_type":"service_type"}'),
('seed-geo-01','geographic','Zurich city','zurich',10,50,'{"match_type":"city","canton":"Zurich"}'),
('seed-geo-02','geographic','Geneva city','geneva',8,50,'{"match_type":"city","canton":"Geneva"}'),
('seed-geo-03','geographic','Basel city','basel',8,50,'{"match_type":"city","canton":"Basel-Stadt"}'),
('seed-geo-04','geographic','Bern city','bern',7,50,'{"match_type":"city","canton":"Bern"}'),
('seed-geo-05','geographic','Lausanne city','lausanne',7,50,'{"match_type":"city","canton":"Vaud"}'),
('seed-geo-06','geographic','Lucerne city','lucerne',5,50,'{"match_type":"city","canton":"Lucerne"}')
ON CONFLICT(id) DO NOTHING;

-- 12. Default connector schedules.
INSERT INTO scheduled_ingestions
(id, connector_type, connector_name, config, schedule_cron, is_active)
VALUES
('seed-schedule-anibis','anibis','Anibis Services',
 '{"services":["cleaning","moving","clearance"],"max_results":50}',
 '*/30 * * * *',1),
('seed-schedule-homegate','homegate','Homegate Properties',
 '{"max_results":30}','0 * * * *',0),
('seed-schedule-tutti','tutti','Tutti.ch Marketplace',
 '{"max_results":30}','0 * * * *',0)
ON CONFLICT(id) DO NOTHING;

-- 13. Initialize scheduler jobs from existing schedules.
INSERT INTO scheduler_jobs
(id, connector_id, connector_name, connector_type, schedule_cron, is_enabled)
SELECT
    'seed-job-' || id,
    id,
    connector_name,
    connector_type,
    COALESCE(schedule_cron,'*/30 * * * *'),
    is_active
FROM scheduled_ingestions
WHERE NOT EXISTS (
    SELECT 1 FROM scheduler_jobs
    WHERE scheduler_jobs.connector_id = scheduled_ingestions.id
);

-- 14. Initial system health components.
INSERT INTO system_health (id, component, status)
VALUES
('seed-health-scheduler','scheduler','healthy'),
('seed-health-connectors','connectors','healthy'),
('seed-health-database','database','healthy'),
('seed-health-scoring','scoring_engine','healthy'),
('seed-health-priority','priority_engine','healthy')
ON CONFLICT(component) DO NOTHING;

-- 15. Default error classifications.
INSERT INTO error_classifications
(id,error_pattern,error_type,severity,recovery_strategy,retry_allowed,retry_delay_seconds,max_retries)
VALUES
('seed-error-01','ECONNREFUSED','network',2,'Retry with backoff',1,30,5),
('seed-error-02','ETIMEDOUT','timeout',2,'Retry with longer timeout',1,60,3),
('seed-error-03','ENOTFOUND','network',2,'Retry with backoff',1,30,3),
('seed-error-04','rate limit','rate_limit',3,'Wait and retry',1,300,2),
('seed-error-05','429','rate_limit',3,'Wait and retry',1,300,2),
('seed-error-06','503','transient',2,'Retry with backoff',1,60,3),
('seed-error-07','502','transient',2,'Retry with backoff',1,60,3),
('seed-error-08','401','configuration',4,'Check credentials',0,0,0),
('seed-error-09','403','configuration',4,'Check permissions',0,0,0),
('seed-error-10','404','permanent',3,'Resource not found',0,0,0),
('seed-error-11','validation','permanent',3,'Fix data format',0,0,0),
('seed-error-12','duplicate','permanent',2,'Skip duplicate',0,0,0)
ON CONFLICT(id) DO NOTHING;
