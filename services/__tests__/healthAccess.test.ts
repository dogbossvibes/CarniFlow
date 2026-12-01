/* eslint-disable import/first */
jest.mock('@/lib/supabase', () => ({ supabase: {} }));
jest.mock('@/services/connectionService', () => ({ listConnections: jest.fn() }));

import { careGrantNeedsEnd, HEALTH_PRESET_PERMISSIONS, healthGrantStatus, permissionsForPreset } from '@/services/healthService';

describe('health access grant presets', () => {
  it('keeps presets granular and read-only', () => {
    expect(permissionsForPreset('trainer')).toEqual(['can_view_health_summary', 'can_view_weight']);
    expect(permissionsForPreset('vet')).toContain('can_view_vet_reports');
    expect(permissionsForPreset('vet')).not.toContain('can_edit_health');
    expect(permissionsForPreset('vet')).not.toContain('can_add_vet_notes');
    expect(HEALTH_PRESET_PERMISSIONS.family).toContain('can_view_medications');
  });

  it('keeps the care preset to what a sitter needs', () => {
    expect([...permissionsForPreset('caregiver')].sort()).toEqual(['can_view_allergies', 'can_view_care_profile', 'can_view_emergency_info', 'can_view_medications']);
    expect(permissionsForPreset('family')).not.toContain('can_view_care_profile');
  });

  it('reports active, future, expired and revoked states from timestamps', () => {
    const now = new Date('2026-09-23T12:00:00Z');
    expect(healthGrantStatus({ starts_at: '2026-09-23T11:00:00Z', expires_at: null, revoked_at: null }, now)).toBe('active');
    expect(healthGrantStatus({ starts_at: '2026-09-24T00:00:00Z', expires_at: null, revoked_at: null }, now)).toBe('future');
    expect(healthGrantStatus({ starts_at: '2026-09-20T00:00:00Z', expires_at: '2026-09-22T00:00:00Z', revoked_at: null }, now)).toBe('expired');
    expect(healthGrantStatus({ starts_at: '2026-09-20T00:00:00Z', expires_at: null, revoked_at: '2026-09-21T00:00:00Z' }, now)).toBe('revoked');
  });
});

describe('careGrantNeedsEnd', () => {
  const end = new Date('2026-12-24T00:00:00Z');
  const legacy = { role_preset: 'caregiver' as const, expires_at: null };

  it('requires an end date for a new caregiver share', () => {
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: true, editing: null })).toBe(true);
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: false, editing: null })).toBe(true);
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: end, canViewCareProfile: true, editing: null })).toBe(false);
  });

  it('keeps an old unlimited caregiver share savable without changing its rights', () => {
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: false, editing: legacy })).toBe(false);
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: false, editing: { ...legacy, can_view_care_profile: false } })).toBe(false);
  });

  it('requires an end date once the old share gets the care profile', () => {
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: true, editing: legacy })).toBe(true);
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: true, editing: { ...legacy, can_view_care_profile: true } })).toBe(true);
  });

  it('does not exempt other shares switched to caregiver', () => {
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: false, editing: { role_preset: 'family', expires_at: null } })).toBe(true);
    expect(careGrantNeedsEnd({ preset: 'caregiver', expiresAt: null, canViewCareProfile: false, editing: { ...legacy, expires_at: '2026-12-01T00:00:00Z' } })).toBe(true);
  });

  it('never requires an end date for other presets', () => {
    expect(careGrantNeedsEnd({ preset: 'family', expiresAt: null, canViewCareProfile: true, editing: null })).toBe(false);
  });
});
