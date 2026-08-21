export type ActorType = 'human' | 'child' | 'service' | 'agent' | 'device';
export type TenantType = 'family' | 'school' | 'platform';
export type OwnerType = 'family' | 'school' | 'platform' | 'public';
export type PrivacyClass =
  | 'public'
  | 'internal'
  | 'family_private'
  | 'school_restricted'
  | 'child_sensitive'
  | 'highly_sensitive'
  | 'security_secret';
export type EmergencyMode =
  | 'normal'
  | 'external_ai_paused'
  | 'publication_frozen'
  | 'read_only_safe_mode'
  | 'tenant_isolated'
  | 'global_lockdown';
export type EmergencyOperation =
  | 'read_public_content'
  | 'read_family_content'
  | 'write_family_content'
  | 'external_ai_egress'
  | 'publish_generated_content'
  | 'modify_permissions'
  | 'export_data'
  | 'run_agent';
