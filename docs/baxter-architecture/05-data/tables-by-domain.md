# Tables by domain

Migration number that created each table is in brackets.

## Users, roles, departments

- `profiles` [001] — 1:1 with `auth.users`; role, `department_id` → `departments`, text `department` [035]. Almost every `created_by` / actor column points here.
- `departments` [026]
- `slack_user_mappings` [003] — Slack user ↔ Baxter user

## Property Research

- `reports` [001] — one per researched address (→ profiles)
- Children: `property_facts`, `property_source_claims`, `report_conflicts`, `report_sources`, `parcel_geometry`, `site_observations`, `pem_preparations` (PEM prep worksheet — not PEM NEAT)
- `jurisdiction_connectors`, `connector_health_checks` [001]
- `provider_call_logs` [003] → reports
- `jurisdiction_rules` [041] → knowledge_entries

## Job queue

- `report_jobs` [003] — the single generic queue for all 18 job types (despite the name). See [../04-infrastructure/background-jobs.md](../04-infrastructure/background-jobs.md).

## Knowledge & Baxter AI

- `knowledge_entries` [006], `knowledge_entry_revisions`, `knowledge_sources`, `knowledge_uploads` [012], `knowledge_units` [016, embeddings 017]
- Google: `google_sync_folders` [008], `google_source_selections`, `google_synced_files`, `google_sync_runs` [011], `google_connections`, `google_oauth_states` [013]
- Chat: `baxter_conversations` → `baxter_messages` → `baxter_message_sources` [007]; `baxter_message_feedback` [010]
- Evals: `baxter_eval_cases`, `baxter_eval_runs` [017]
- Governance: `governance_versions`, `governance_version_sections`, `governance_domain_owners`, `governance_section_approvals` [038]
- Process Rulebook: `rulebook_versions`, `process_stages`, `process_steps`, `process_step_raci`, `process_step_data_requirements`, `process_roles`, `process_role_assignments` [022]
- Monitoring: `monitoring_settings`, `monitoring_runs`, `monitoring_findings`, `ghl_rulebook_mappings`, `rulebook_admin_audit` [023]
- GoHighLevel: `ghl_connections`, `ghl_oauth_states`, `ghl_reference_cache`, `ghl_action_audit` [020], `ghl_pending_actions` [021]

## Slack

- `slack_processed_events` [008], `slack_event_receipts` [009], `slack_user_profiles`, `slack_channel_profiles` [019], `slack_search_connections`, `slack_search_oauth_states` [029]

## AI workforce [067]

- `ai_departments`; `ai_agents` (self-FK "reports to"; cycle blocked by trigger)
- `ai_agent_config_versions`, `ai_agent_access_policies`, `ai_agent_runtime_status`
- `ai_tasks` (self-FK parent task), `ai_task_events`, `ai_approval_requests`
- `ai_knowledge_documents`, `ai_knowledge_document_agents`, `ai_knowledge_chunks` (embeddings)
- `ai_onboarding_templates`, `_template_steps`, `_instances`, `_instance_steps` (legacy)
- `ai_workspace_settings` (singleton; animation settings [069]), `ai_audit_log`

## Sam Operations / HR

- [071] `ops_entities`, `ops_decisions`, `ops_autonomy_rules`, `ops_people`, `ops_workflow_templates`, `_versions`, `_instances`, `_steps`, `ops_actions`, `ops_documents`, `ops_contract_templates`, `ops_contracts`, `ops_insurance_policies`, `ops_reminders`, `ops_surveys`, `ops_vacancies`, `ops_interviews`, `ops_timecard_checks`, `ops_integration_settings`
- [072] `bamboohr_connections`, `bamboohr_oauth_states`, `bamboohr_identity_links`
- [082] `ops_lifecycle_sources`, `ops_lifecycle_events`, `ops_compliance_verifications`, `ops_software_platforms`, `ops_access_grants`, `ops_compliance_calendar`, `ops_compliance_occurrences`, `ops_comm_templates`
- [087] `ops_kit_versions`, `ops_kit_files`, `ops_kit_facts`, `ops_kit_cases`, `ops_kit_reports`, `ops_qa_flags`, `ops_qa_events`

## JobTread cache (`jt_*`, keyed by JobTread IDs, mostly no FKs)

- [068] `jt_connection`, `jt_sync_runs`, `jt_custom_fields`, `jt_semantic_fields`, `jt_jobs`, `jt_catalog_models`
- [070] `jt_documents`, `jt_entity_catalog`
- [075] `jt_cost_items`, `jt_tasks`, `jt_accounts`, `jt_contacts`, `jt_users`, `jt_daily_logs`, `jt_files`, `jt_payments`, `jt_time_entries`, `jt_sync_settings`, `jt_sync_entities`, `jt_sync_entity_runs`
- `jt_cost_groups` [077], `jt_custom_field_history`, `jt_field_catalog_refreshes` [080], `jt_field_mappings` [083]

## Reporting (`bi_*` — prefix because `reports` belongs to Property Research)

- [068] `bi_reports`, `bi_report_revisions`, `bi_report_shares`, `bi_report_views`, `bi_report_pins`, `bi_report_chat_messages`, `bi_report_executions`
- [070] `bi_report_sessions`, `bi_chat_attachments`, `bi_rule_sets`, `bi_commission_rates`, `bi_project_assignments`, `bi_rule_changes`
- [073] `bi_report_groups`, `bi_report_group_items`, `bi_report_suggestion_states`, `bi_report_user_prefs`
- `bi_value_mappings` [075], `bi_related_fields` [078]
- [079] `bi_metrics`, `bi_metric_versions`, `bi_report_relationships`, `bi_report_saved_views`
- [081] `bi_report_rule_bindings`, `bi_rule_operations`, view `bi_rule_set_audit`
- [084] Financial: `bi_financial_settings`, `bi_pp_config`, `bi_pp_config_history`, `bi_pp_links`, `bi_snapshot_settings`, `bi_snapshot_runs`, `bi_snapshots` (immutable), `bi_alert_rules`, `bi_alert_events`, `bi_alert_deliveries`, `bi_alert_audit`

## PEM NEAT

- `pem_neats` → `pem_neat_generations` [025]

## Site Inspections

- Templates [046]: `inspection_templates` → `_sections` → `_items` → `_sub_questions` → `_sub_question_options`
- Records [047]: `site_inspections` (→ expense_jobs, templates), `site_inspection_responses`, `site_inspection_media`, `site_inspection_item_summaries` [051]

## Receipts, inventory, projects

- `expense_jobs` [044] — shared project list (from Master Project Log)
- `receipts` [044] → expense_jobs
- `inventory_orders`, `inventory_items`, `inventory_statuses`, `inventory_storage_states` [058]
- `project_setup_settings`, `project_setup_runs`, `project_setup_steps` [031]

## Tours, surveys, configurator

- `tours` → `scenes` → `hotspots` [060]
- `surveys` → `survey_questions`, `survey_responses` → `survey_answers` [065]
- `configurator_documents`, `configurator_releases`, `configurator_assets` [086]

## Settings & search

- `branding_settings` [003]
- `global_search_index`, `global_search_providers`, `global_search_synonyms`, `global_search_recents` [074]

## No customer table

Customer data lives in GoHighLevel; Customer Center assembles it on demand.
