export const SUPER_ADMIN_CODE = '50';
export const TEAM_ROLES = ['BUFFET', 'CLEANER'] as const;
export type TeamRole = typeof TEAM_ROLES[number];
export const OFFICE_ROLES = ['EMPLOYEE', ...TEAM_ROLES] as const;
export type Role = typeof OFFICE_ROLES[number] | 'RUNNER' | 'ADMIN';
export type Kind = 'MENU' | 'CLEANING';
export type Status = 'REQUESTED' | 'ACCEPTED' | 'ON_THE_WAY' | 'IN_PROGRESS' | 'DELIVERED' | 'DONE' | 'CANCELLED' | 'PARTIAL' | 'UNABLE';
export type Locale = 'en' | 'ar';
export type User = { id: string; name: string; role: Role; areaId: string | null; active: boolean; mustChangePin: boolean; canAdmin?: boolean; workRole?: Role; isTeamLead?: boolean };
export type Area = { id: string; nameEn: string; nameAr: string; floor: number | null };
export type MenuItem = { id: string; nameEn: string; nameAr: string; category: 'HOT' | 'COLD'; icon: string; available: boolean; options: Record<string, string[]> };
export type Item = { menuId: string; nameEn: string; nameAr: string; quantity: number; options: Record<string, string> };
export type Job = { id: string; number: number; kind: Kind; userId: string; userName: string; areaId: string; areaNameEn: string; areaNameAr: string; floor: number | null; runnerId: string | null; runnerName: string | null; status: Status; items: Item[]; customText: string; note: string; cleaningType: string | null; preferredAt: string | null; createdAt: string; updatedAt: string; reason: string; handoverTo: string | null; handoverNote: string };
export type CleaningLog = { id: string; areaId: string; type: string; cleanedAt: string; runnerName: string };
export type Settings = { officeName: string; serviceMode: 'OPEN' | 'SCHEDULE' | 'CLOSED'; timezone: string; start: string; end: string; days: number[]; officeRoster?: boolean };
export type Snapshot = { user: User | null; users: User[]; areas: Area[]; menu: MenuItem[]; jobs: Job[]; cleaningLogs: CleaningLog[]; lastFullClean: CleaningLog | null; settings: Settings; serviceOpen: boolean };
export const ACTIVE: Status[] = ['REQUESTED', 'ACCEPTED', 'ON_THE_WAY', 'IN_PROGRESS'];
export const CLEANING_TYPES = ['FULL', 'TRASH', 'FLOOR', 'BATHROOM', 'OTHER'] as const;

export function nextJobStatus(kind: Kind, expected: unknown): Status | undefined {
  if (expected === 'ACCEPTED') return kind === 'MENU' ? 'ON_THE_WAY' : 'IN_PROGRESS';
  if (kind === 'MENU' && expected === 'ON_THE_WAY') return 'DELIVERED';
  if (kind === 'CLEANING' && expected === 'IN_PROGRESS') return 'DONE';
}

export function handlesRequests(role: Role, kind: Kind, officeRoster: boolean | undefined): boolean {
  if (officeRoster) return kind === 'MENU' ? role === 'BUFFET' : role === 'CLEANER';
  return role === 'RUNNER' || role === 'ADMIN';
}
