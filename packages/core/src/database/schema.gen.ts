import { Effect } from "effect"
import type { DatabaseMigration } from "./migration.js"

const schema: Omit<DatabaseMigration.Migration, "id"> = {
  up(tx) {
    return Effect.gen(function* () {
      yield* tx.run(`
        CREATE TABLE \`extension_approval\` (
          \`id\` text PRIMARY KEY,
          \`operation\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`target\` text NOT NULL,
          \`scope\` text NOT NULL,
          \`source\` text NOT NULL,
          \`version\` text,
          \`commit_sha\` text,
          \`digest\` text,
          \`permissions\` text NOT NULL,
          \`dependencies\` text NOT NULL,
          \`scripts\` text NOT NULL,
          \`credentials\` text NOT NULL,
          \`fingerprint\` text NOT NULL,
          \`status\` text NOT NULL,
          \`project_id\` text,
          \`requested_by\` text NOT NULL,
          \`requested_at\` integer NOT NULL,
          \`expires_at\` integer NOT NULL,
          \`decided_by\` text,
          \`decided_at\` integer,
          \`consumed_at\` integer,
          \`reason\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`extension_audit\` (
          \`id\` text PRIMARY KEY,
          \`event\` text NOT NULL,
          \`operation\` text,
          \`kind\` text,
          \`target\` text,
          \`project_id\` text,
          \`actor\` text NOT NULL,
          \`outcome\` text NOT NULL,
          \`detail\` text,
          \`time_created\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`project_approval\` (
          \`project_id\` text PRIMARY KEY,
          \`mode\` text DEFAULT 'ask' NOT NULL,
          \`categories\` text,
          \`revision\` integer DEFAULT 1 NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`permission_audit\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text NOT NULL,
          \`session_id\` text NOT NULL,
          \`request_id\` text,
          \`tool_call_id\` text,
          \`action\` text NOT NULL,
          \`category\` text,
          \`mode\` text,
          \`policy_revision\` integer,
          \`capability\` text,
          \`enforcement\` text,
          \`sandbox_revision\` integer,
          \`decision\` text NOT NULL,
          \`execution\` text NOT NULL,
          \`reason\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`account_state\` (
          \`id\` integer PRIMARY KEY,
          \`active_account_id\` text,
          \`active_org_id\` text,
          CONSTRAINT \`fk_account_state_active_account_id_account_id_fk\` FOREIGN KEY (\`active_account_id\`) REFERENCES \`account\`(\`id\`) ON DELETE SET NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`account\` (
          \`id\` text PRIMARY KEY,
          \`email\` text NOT NULL,
          \`url\` text NOT NULL,
          \`access_token\` text NOT NULL,
          \`refresh_token\` text NOT NULL,
          \`token_expiry\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`control_account\` (
          \`email\` text NOT NULL,
          \`url\` text NOT NULL,
          \`access_token\` text NOT NULL,
          \`refresh_token\` text NOT NULL,
          \`token_expiry\` integer,
          \`active\` integer NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`control_account_pk\` PRIMARY KEY(\`email\`, \`url\`)
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_file\` (
          \`project_id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`content_hash\` text NOT NULL,
          \`size\` integer NOT NULL,
          \`mtime\` integer DEFAULT 0 NOT NULL,
          \`language\` text NOT NULL,
          \`grammar_version\` text NOT NULL,
          \`index_version\` integer NOT NULL,
          \`time_indexed\` integer NOT NULL,
          CONSTRAINT \`code_file_pk\` PRIMARY KEY(\`project_id\`, \`path\`)
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_import\` (
          \`project_id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`specifier\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`names\` text NOT NULL,
          \`bindings\` text,
          \`line\` integer NOT NULL,
          \`column\` integer NOT NULL,
          CONSTRAINT \`code_import_pk\` PRIMARY KEY(\`project_id\`, \`path\`, \`specifier\`, \`line\`, \`column\`)
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_index_metadata\` (
          \`project_id\` text PRIMARY KEY,
          \`directory\` text NOT NULL,
          \`status\` text DEFAULT 'idle' NOT NULL,
          \`index_version\` integer NOT NULL,
          \`grammar_version\` text NOT NULL,
          \`files_total\` integer DEFAULT 0 NOT NULL,
          \`files_indexed\` integer DEFAULT 0 NOT NULL,
          \`symbols_total\` integer DEFAULT 0 NOT NULL,
          \`time_started\` integer,
          \`time_indexed\` integer,
          \`error\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_reference\` (
          \`project_id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`name\` text NOT NULL,
          \`member\` text,
          \`kind\` text NOT NULL,
          \`specifier\` text,
          \`namespace\` integer DEFAULT false NOT NULL,
          \`line\` integer NOT NULL,
          \`column\` integer NOT NULL,
          \`end_line\` integer NOT NULL,
          \`end_column\` integer NOT NULL,
          \`enclosing\` text,
          CONSTRAINT \`code_reference_pk\` PRIMARY KEY(\`project_id\`, \`path\`, \`line\`, \`column\`, \`kind\`, \`name\`)
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`code_symbol\` (
          \`project_id\` text NOT NULL,
          \`id\` text NOT NULL,
          \`path\` text NOT NULL,
          \`language\` text NOT NULL,
          \`name\` text NOT NULL,
          \`qualified_name\` text NOT NULL,
          \`kind\` text NOT NULL,
          \`parent_id\` text,
          \`signature\` text NOT NULL,
          \`visibility\` text NOT NULL,
          \`exported\` text NOT NULL,
          \`line\` integer NOT NULL,
          \`column\` integer NOT NULL,
          \`end_line\` integer NOT NULL,
          \`end_column\` integer NOT NULL,
          \`decorators\` text,
          \`framework\` text,
          \`imports\` text NOT NULL,
          CONSTRAINT \`code_symbol_pk\` PRIMARY KEY(\`project_id\`, \`id\`)
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`credential\` (
          \`id\` text PRIMARY KEY,
          \`integration_id\` text,
          \`label\` text NOT NULL,
          \`value\` text NOT NULL,
          \`connector_id\` text,
          \`method_id\` text,
          \`active\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`environment_access_audit\` (
          \`id\` text PRIMARY KEY,
          \`variable_id\` text NOT NULL,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`integration_id\` text,
          \`operation\` text NOT NULL,
          \`decision\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`environment_access_grant\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`environment\` text NOT NULL,
          \`integration\` text NOT NULL,
          \`variable_id\` text DEFAULT '' NOT NULL,
          \`operation\` text NOT NULL,
          \`decision\` text NOT NULL,
          \`scope\` text NOT NULL,
          \`execution_id\` text DEFAULT '' NOT NULL,
          \`expires_at\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`environment_default\` (
          \`id\` text PRIMARY KEY,
          \`scope\` text NOT NULL,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`integration\` text DEFAULT '' NOT NULL,
          \`environment\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`environment_variable\` (
          \`id\` text PRIMARY KEY,
          \`key\` text NOT NULL,
          \`type\` text NOT NULL,
          \`description\` text,
          \`is_secret\` integer NOT NULL,
          \`scope\` text NOT NULL,
          \`project_id\` text DEFAULT '' NOT NULL,
          \`profile\` text DEFAULT 'default' NOT NULL,
          \`integration\` text DEFAULT '' NOT NULL,
          \`value_text\` text,
          \`value_secret\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`event_sequence\` (
          \`aggregate_id\` text PRIMARY KEY,
          \`seq\` integer NOT NULL,
          \`owner_id\` text
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`event\` (
          \`id\` text PRIMARY KEY,
          \`aggregate_id\` text NOT NULL,
          \`seq\` integer NOT NULL,
          \`created\` integer DEFAULT 0 NOT NULL,
          \`type\` text NOT NULL,
          \`data\` text NOT NULL,
          CONSTRAINT \`fk_event_aggregate_id_event_sequence_aggregate_id_fk\` FOREIGN KEY (\`aggregate_id\`) REFERENCES \`event_sequence\`(\`aggregate_id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`kv\` (
          \`key\` text PRIMARY KEY,
          \`value\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`permission\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text NOT NULL,
          \`action\` text NOT NULL,
          \`resource\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_permission_project_id_project_id_fk\` FOREIGN KEY (\`project_id\`) REFERENCES \`project\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`project_v2\` (
          \`id\` text PRIMARY KEY,
          \`name\` text NOT NULL,
          \`description\` text,
          \`instructions\` text,
          \`icon\` text,
          \`color\` text,
          \`roots\` text NOT NULL,
          \`default_root\` text,
          \`preferences\` text,
          \`is_pinned\` integer DEFAULT false NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          \`time_active\` integer DEFAULT 0 NOT NULL,
          \`time_archived\` integer
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`project_directory\` (
          \`project_id\` text NOT NULL,
          \`directory\` text NOT NULL,
          \`type\` text,
          \`strategy\` text,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`project_directory_pk\` PRIMARY KEY(\`project_id\`, \`directory\`),
          CONSTRAINT \`fk_project_directory_project_id_project_id_fk\` FOREIGN KEY (\`project_id\`) REFERENCES \`project\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`project\` (
          \`id\` text PRIMARY KEY,
          \`worktree\` text NOT NULL,
          \`vcs\` text,
          \`name\` text,
          \`icon_url\` text,
          \`icon_url_override\` text,
          \`icon_color\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          \`time_initialized\` integer,
          \`time_active\` integer DEFAULT 0 NOT NULL,
          \`time_archived\` integer,
          \`sandboxes\` text NOT NULL,
          \`commands\` text
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`sandbox_policy\` (
          \`project_id\` text PRIMARY KEY,
          \`mode\` text DEFAULT 'standard' NOT NULL,
          \`capabilities\` text,
          \`revision\` integer DEFAULT 1 NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`schedule_run\` (
          \`id\` text PRIMARY KEY,
          \`schedule_id\` text NOT NULL,
          \`trigger\` text NOT NULL,
          \`status\` text NOT NULL,
          \`slot\` integer NOT NULL,
          \`attempt\` integer DEFAULT 0 NOT NULL,
          \`session_id\` text,
          \`error\` text,
          \`time_started\` integer NOT NULL,
          \`time_completed\` integer,
          CONSTRAINT \`fk_schedule_run_schedule_id_schedule_id_fk\` FOREIGN KEY (\`schedule_id\`) REFERENCES \`schedule\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`schedule\` (
          \`id\` text PRIMARY KEY,
          \`title\` text NOT NULL,
          \`prompt\` text NOT NULL,
          \`agent\` text,
          \`model\` text,
          \`project_v2_id\` text,
          \`kind\` text NOT NULL,
          \`at\` integer,
          \`every_minutes\` integer,
          \`cron\` text,
          \`timezone\` text NOT NULL,
          \`enabled\` integer DEFAULT true NOT NULL,
          \`paused\` integer DEFAULT false NOT NULL,
          \`next_run_at\` integer,
          \`last_run_at\` integer,
          \`session_id\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_schedule_project_v2_id_project_v2_id_fk\` FOREIGN KEY (\`project_v2_id\`) REFERENCES \`project_v2\`(\`id\`) ON DELETE SET NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`instruction_blob\` (
          \`hash\` text PRIMARY KEY,
          \`value\` text
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`instruction_entry\` (
          \`session_id\` text NOT NULL,
          \`key\` text NOT NULL,
          \`value\` text,
          \`removed\` integer DEFAULT false NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`instruction_entry_pk\` PRIMARY KEY(\`session_id\`, \`key\`),
          CONSTRAINT \`fk_instruction_entry_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`instruction_state\` (
          \`session_id\` text PRIMARY KEY,
          \`epoch_start\` integer NOT NULL,
          \`through_seq\` integer NOT NULL,
          \`initial_values\` text NOT NULL,
          \`current_values\` text NOT NULL,
          CONSTRAINT \`fk_instruction_state_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_inbox\` (
          \`id\` text PRIMARY KEY,
          \`session_id\` text NOT NULL,
          \`type\` text NOT NULL,
          \`payload\` text NOT NULL,
          \`delivery\` text NOT NULL,
          \`enqueued_seq\` integer NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`fk_session_inbox_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_message\` (
          \`id\` text PRIMARY KEY,
          \`session_id\` text NOT NULL,
          \`type\` text NOT NULL,
          \`seq\` integer NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          \`data\` text NOT NULL,
          CONSTRAINT \`fk_session_message_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_pending\` (
          \`id\` text PRIMARY KEY,
          \`session_id\` text NOT NULL,
          \`type\` text NOT NULL,
          \`data\` text NOT NULL,
          \`delivery\` text,
          \`admitted_seq\` integer NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`fk_session_pending_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_revert_undo\` (
          \`session_id\` text PRIMARY KEY,
          \`data\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`fk_session_revert_undo_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_v2\` (
          \`id\` text PRIMARY KEY,
          \`project_id\` text NOT NULL,
          \`project_v2_id\` text,
          \`workspace_id\` text,
          \`parent_id\` text,
          \`fork_session_id\` text,
          \`fork_boundary\` text,
          \`slug\` text NOT NULL,
          \`directory\` text NOT NULL,
          \`path\` text,
          \`title\` text,
          \`version\` text NOT NULL,
          \`share_url\` text,
          \`summary_additions\` integer,
          \`summary_deletions\` integer,
          \`summary_files\` integer,
          \`summary_diffs\` text,
          \`metadata\` text,
          \`cost\` real DEFAULT 0 NOT NULL,
          \`tokens_input\` integer DEFAULT 0 NOT NULL,
          \`tokens_output\` integer DEFAULT 0 NOT NULL,
          \`tokens_reasoning\` integer DEFAULT 0 NOT NULL,
          \`tokens_cache_read\` integer DEFAULT 0 NOT NULL,
          \`tokens_cache_write\` integer DEFAULT 0 NOT NULL,
          \`revert\` text,
          \`permission\` text,
          \`agent\` text,
          \`model\` text,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          \`time_idle\` integer,
          \`time_viewed\` integer,
          \`idle_outcome\` text,
          \`time_compacting\` integer,
          \`time_archived\` integer,
          \`time_suspended\` integer,
          \`resume_attempts\` integer DEFAULT 0 NOT NULL,
          \`queue_held\` integer DEFAULT false NOT NULL,
          CONSTRAINT \`fk_session_v2_project_id_project_id_fk\` FOREIGN KEY (\`project_id\`) REFERENCES \`project\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_v2_project_v2_id_project_v2_id_fk\` FOREIGN KEY (\`project_v2_id\`) REFERENCES \`project_v2\`(\`id\`) ON DELETE SET NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_attempt\` (
          \`id\` integer PRIMARY KEY AUTOINCREMENT,
          \`plan_id\` text NOT NULL,
          \`task_id\` text NOT NULL,
          \`attempt\` integer NOT NULL,
          \`agent\` text NOT NULL,
          \`status\` text NOT NULL,
          \`error\` text,
          \`time_started\` integer,
          \`time_completed\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_attempt_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_task_attempt_task_id_session_task_id_fk\` FOREIGN KEY (\`task_id\`) REFERENCES \`session_task\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_control\` (
          \`id\` integer PRIMARY KEY AUTOINCREMENT,
          \`plan_id\` text NOT NULL,
          \`task_id\` text,
          \`action\` text NOT NULL,
          \`actor\` text NOT NULL,
          \`reason\` text,
          \`attempt\` integer,
          \`accepted\` integer NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_control_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_edge\` (
          \`plan_id\` text NOT NULL,
          \`task_id\` text NOT NULL,
          \`depends_on\` text NOT NULL,
          CONSTRAINT \`session_task_edge_pk\` PRIMARY KEY(\`task_id\`, \`depends_on\`),
          CONSTRAINT \`fk_session_task_edge_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_task_edge_task_id_session_task_id_fk\` FOREIGN KEY (\`task_id\`) REFERENCES \`session_task\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_task_edge_depends_on_session_task_id_fk\` FOREIGN KEY (\`depends_on\`) REFERENCES \`session_task\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_evidence\` (
          \`id\` integer PRIMARY KEY AUTOINCREMENT,
          \`plan_id\` text NOT NULL,
          \`task_id\` text NOT NULL,
          \`attempt\` integer,
          \`type\` text NOT NULL,
          \`source\` text NOT NULL,
          \`reference\` text NOT NULL,
          \`status\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_evidence_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE,
          CONSTRAINT \`fk_session_task_evidence_task_id_session_task_id_fk\` FOREIGN KEY (\`task_id\`) REFERENCES \`session_task\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_plan\` (
          \`id\` text PRIMARY KEY,
          \`session_id\` text NOT NULL,
          \`request\` text NOT NULL,
          \`status\` text NOT NULL,
          \`paused\` integer DEFAULT false NOT NULL,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_plan_session_id_session_v2_id_fk\` FOREIGN KEY (\`session_id\`) REFERENCES \`session_v2\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_revision\` (
          \`plan_id\` text NOT NULL,
          \`revision\` integer NOT NULL,
          \`previous_revision\` integer NOT NULL,
          \`actor\` text NOT NULL,
          \`reason\` text,
          \`operations\` text NOT NULL,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`session_task_revision_pk\` PRIMARY KEY(\`plan_id\`, \`revision\`),
          CONSTRAINT \`fk_session_task_revision_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task\` (
          \`id\` text PRIMARY KEY,
          \`plan_id\` text NOT NULL,
          \`parent_id\` text,
          \`position\` integer NOT NULL,
          \`description\` text NOT NULL,
          \`objective\` text NOT NULL,
          \`type\` text NOT NULL,
          \`status\` text NOT NULL,
          \`agent\` text NOT NULL,
          \`mutation\` text NOT NULL,
          \`access\` text NOT NULL,
          \`capabilities\` text NOT NULL,
          \`expected_output\` text NOT NULL,
          \`acceptance\` text,
          \`priority\` integer DEFAULT 0 NOT NULL,
          \`cost\` text,
          \`attempts\` integer DEFAULT 0 NOT NULL,
          \`reason\` text,
          \`error\` text,
          \`result\` text,
          \`task_session_id\` text,
          \`time_started\` integer,
          \`time_completed\` integer,
          \`time_created\` integer NOT NULL,
          \`time_updated\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`session_task_timeline\` (
          \`id\` integer PRIMARY KEY AUTOINCREMENT,
          \`event_id\` text NOT NULL,
          \`plan_id\` text NOT NULL,
          \`task_id\` text,
          \`attempt\` integer,
          \`kind\` text NOT NULL,
          \`initiator\` text NOT NULL,
          \`detail\` text,
          \`at\` integer NOT NULL,
          CONSTRAINT \`fk_session_task_timeline_plan_id_session_task_plan_id_fk\` FOREIGN KEY (\`plan_id\`) REFERENCES \`session_task_plan\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`workspace\` (
          \`id\` text PRIMARY KEY,
          \`provider\` text NOT NULL,
          \`binding\` text,
          \`created_at\` integer NOT NULL,
          \`last_used_at\` integer NOT NULL
        );
      `)
      yield* tx.run(`
        CREATE TABLE \`worktree\` (
          \`project_id\` text NOT NULL,
          \`directory\` text NOT NULL,
          \`strategy\` text,
          \`time_created\` integer NOT NULL,
          CONSTRAINT \`worktree_pk\` PRIMARY KEY(\`project_id\`, \`directory\`),
          CONSTRAINT \`fk_worktree_project_id_project_id_fk\` FOREIGN KEY (\`project_id\`) REFERENCES \`project\`(\`id\`) ON DELETE CASCADE
        );
      `)
      yield* tx.run(
        `CREATE INDEX \`extension_approval_status_time_idx\` ON \`extension_approval\` (\`status\`,\`requested_at\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`extension_approval_project_idx\` ON \`extension_approval\` (\`project_id\`,\`requested_at\`);`,
      )
      yield* tx.run(`CREATE INDEX \`extension_audit_time_idx\` ON \`extension_audit\` (\`time_created\`);`)
      yield* tx.run(
        `CREATE INDEX \`permission_audit_project_time_idx\` ON \`permission_audit\` (\`project_id\`,\`time_created\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`permission_audit_session_call_idx\` ON \`permission_audit\` (\`session_id\`,\`tool_call_id\`);`,
      )
      yield* tx.run(`CREATE INDEX \`code_file_project_language_idx\` ON \`code_file\` (\`project_id\`,\`language\`);`)
      yield* tx.run(`CREATE INDEX \`code_import_project_path_idx\` ON \`code_import\` (\`project_id\`,\`path\`);`)
      yield* tx.run(`CREATE INDEX \`code_reference_project_name_idx\` ON \`code_reference\` (\`project_id\`,\`name\`);`)
      yield* tx.run(
        `CREATE INDEX \`code_reference_project_member_idx\` ON \`code_reference\` (\`project_id\`,\`member\`);`,
      )
      yield* tx.run(`CREATE INDEX \`code_reference_project_path_idx\` ON \`code_reference\` (\`project_id\`,\`path\`);`)
      yield* tx.run(`CREATE INDEX \`code_symbol_project_name_idx\` ON \`code_symbol\` (\`project_id\`,\`name\`);`)
      yield* tx.run(`CREATE INDEX \`code_symbol_project_path_idx\` ON \`code_symbol\` (\`project_id\`,\`path\`);`)
      yield* tx.run(`CREATE INDEX \`code_symbol_project_kind_idx\` ON \`code_symbol\` (\`project_id\`,\`kind\`);`)
      yield* tx.run(
        `CREATE INDEX \`environment_access_audit_variable_idx\` ON \`environment_access_audit\` (\`variable_id\`,\`time_created\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`environment_access_grant_lookup_idx\` ON \`environment_access_grant\` (\`project_id\`,\`environment\`,\`integration\`,\`operation\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`environment_access_grant_execution_idx\` ON \`environment_access_grant\` (\`execution_id\`);`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`environment_default_scope_idx\` ON \`environment_default\` (\`scope\`,\`project_id\`,\`integration\`);`,
      )
      yield* tx.run(`CREATE INDEX \`environment_default_project_idx\` ON \`environment_default\` (\`project_id\`);`)
      yield* tx.run(
        `CREATE UNIQUE INDEX \`environment_variable_scope_key_idx\` ON \`environment_variable\` (\`scope\`,\`project_id\`,\`profile\`,\`integration\`,\`key\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`environment_variable_lookup_idx\` ON \`environment_variable\` (\`scope\`,\`project_id\`,\`profile\`,\`integration\`,\`key\`);`,
      )
      yield* tx.run(`CREATE INDEX \`environment_variable_environment_idx\` ON \`environment_variable\` (\`profile\`);`)
      yield* tx.run(
        `CREATE INDEX \`environment_variable_integration_idx\` ON \`environment_variable\` (\`integration\`);`,
      )
      yield* tx.run(`CREATE INDEX \`environment_variable_updated_idx\` ON \`environment_variable\` (\`time_updated\`);`)
      yield* tx.run(`CREATE UNIQUE INDEX \`event_aggregate_seq_idx\` ON \`event\` (\`aggregate_id\`,\`seq\`);`)
      yield* tx.run(`CREATE INDEX \`event_aggregate_type_seq_idx\` ON \`event\` (\`aggregate_id\`,\`type\`,\`seq\`);`)
      yield* tx.run(
        `CREATE UNIQUE INDEX \`permission_project_action_resource_idx\` ON \`permission\` (\`project_id\`,\`action\`,\`resource\`);`,
      )
      yield* tx.run(`CREATE INDEX \`project_v2_time_active_idx\` ON \`project_v2\` (\`time_active\`);`)
      yield* tx.run(`CREATE INDEX \`project_v2_time_archived_idx\` ON \`project_v2\` (\`time_archived\`);`)
      yield* tx.run(`CREATE INDEX \`project_v2_is_pinned_idx\` ON \`project_v2\` (\`is_pinned\`);`)
      yield* tx.run(`CREATE UNIQUE INDEX \`schedule_run_slot_idx\` ON \`schedule_run\` (\`schedule_id\`,\`slot\`);`)
      yield* tx.run(`CREATE INDEX \`schedule_run_started_idx\` ON \`schedule_run\` (\`schedule_id\`,\`time_started\`);`)
      yield* tx.run(`CREATE INDEX \`schedule_next_run_idx\` ON \`schedule\` (\`next_run_at\`);`)
      yield* tx.run(`CREATE INDEX \`schedule_project_idx\` ON \`schedule\` (\`project_v2_id\`);`)
      yield* tx.run(
        `CREATE INDEX \`session_inbox_session_delivery_seq_idx\` ON \`session_inbox\` (\`session_id\`,\`delivery\`,\`enqueued_seq\`);`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_inbox_session_enqueued_seq_idx\` ON \`session_inbox\` (\`session_id\`,\`enqueued_seq\`);`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_message_session_seq_idx\` ON \`session_message\` (\`session_id\`,\`seq\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_message_session_type_seq_idx\` ON \`session_message\` (\`session_id\`,\`type\`,\`seq\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_message_session_time_created_id_idx\` ON \`session_message\` (\`session_id\`,\`time_created\`,\`id\`);`,
      )
      yield* tx.run(`CREATE INDEX \`session_message_time_created_idx\` ON \`session_message\` (\`time_created\`);`)
      yield* tx.run(
        `CREATE INDEX \`session_pending_session_delivery_seq_idx\` ON \`session_pending\` (\`session_id\`,\`delivery\`,\`admitted_seq\`);`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_pending_session_compaction_idx\` ON \`session_pending\` (\`session_id\`) WHERE "session_pending"."type" = 'compaction';`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_pending_session_admitted_seq_idx\` ON \`session_pending\` (\`session_id\`,\`admitted_seq\`);`,
      )
      yield* tx.run(`CREATE INDEX \`session_v2_project_idx\` ON \`session_v2\` (\`project_id\`);`)
      yield* tx.run(`CREATE INDEX \`session_v2_project_v2_idx\` ON \`session_v2\` (\`project_v2_id\`);`)
      yield* tx.run(`CREATE INDEX \`session_v2_workspace_idx\` ON \`session_v2\` (\`workspace_id\`);`)
      yield* tx.run(`CREATE INDEX \`session_v2_parent_idx\` ON \`session_v2\` (\`parent_id\`);`)
      yield* tx.run(
        `CREATE INDEX \`session_v2_time_suspended_idx\` ON \`session_v2\` (\`time_suspended\`) WHERE "session_v2"."time_suspended" is not null;`,
      )
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_task_attempt_key_idx\` ON \`session_task_attempt\` (\`task_id\`,\`attempt\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_task_attempt_plan_idx\` ON \`session_task_attempt\` (\`plan_id\`,\`attempt\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_task_control_plan_idx\` ON \`session_task_control\` (\`plan_id\`,\`time_created\`);`,
      )
      yield* tx.run(`CREATE INDEX \`session_task_control_task_idx\` ON \`session_task_control\` (\`task_id\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_edge_plan_idx\` ON \`session_task_edge\` (\`plan_id\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_edge_depends_on_idx\` ON \`session_task_edge\` (\`depends_on\`);`)
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_task_evidence_key_idx\` ON \`session_task_evidence\` (\`task_id\`,\`type\`,\`reference\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_task_evidence_plan_idx\` ON \`session_task_evidence\` (\`plan_id\`,\`time_created\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_task_plan_session_idx\` ON \`session_task_plan\` (\`session_id\`,\`time_created\`);`,
      )
      yield* tx.run(`CREATE INDEX \`session_task_plan_status_idx\` ON \`session_task_plan\` (\`status\`);`)
      yield* tx.run(
        `CREATE INDEX \`session_task_revision_plan_idx\` ON \`session_task_revision\` (\`plan_id\`,\`revision\`);`,
      )
      yield* tx.run(`CREATE INDEX \`session_task_plan_position_idx\` ON \`session_task\` (\`plan_id\`,\`position\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_status_idx\` ON \`session_task\` (\`plan_id\`,\`status\`);`)
      yield* tx.run(`CREATE INDEX \`session_task_parent_idx\` ON \`session_task\` (\`parent_id\`);`)
      yield* tx.run(
        `CREATE UNIQUE INDEX \`session_task_timeline_event_idx\` ON \`session_task_timeline\` (\`event_id\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_task_timeline_plan_idx\` ON \`session_task_timeline\` (\`plan_id\`,\`at\`);`,
      )
      yield* tx.run(
        `CREATE INDEX \`session_task_timeline_task_idx\` ON \`session_task_timeline\` (\`task_id\`,\`at\`);`,
      )
    })
  },
}

export default schema
