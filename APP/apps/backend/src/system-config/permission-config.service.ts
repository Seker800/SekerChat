import { Injectable } from '@nestjs/common';
import { getDefaultRolePermissions, type RolePermissions } from '@sekerchat/shared';
import { UpdateSystemConfigDto } from './dto/update-system-config.dto';
import { SystemConfigStoreService } from './system-config-store.service';

@Injectable()
export class PermissionConfigService {
  private cachedRolePermissions: Promise<RolePermissions> | null = null;

  constructor(private readonly store: SystemConfigStoreService) {}

  async getRolePermissions(): Promise<RolePermissions> {
    // Concurrent guards share a single read. A completed update invalidates even pending reads.
    const pending = (this.cachedRolePermissions ??= this.loadRolePermissions());
    try {
      const permissions = await pending;
      return this.cachedRolePermissions === pending ? permissions : this.getRolePermissions();
    } catch (error) {
      if (this.cachedRolePermissions === pending) this.cachedRolePermissions = null;
      throw error;
    }
  }

  private async loadRolePermissions(): Promise<RolePermissions> {
    const raw = await this.store.getValue('rolePermissions');
    if (!raw) return getDefaultRolePermissions();
    try {
      const parsed = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return this.mergeWithDefaults(parsed as RolePermissions);
      }
    } catch {
      // Legacy configurations may be malformed. Preserve the existing role defaults.
    }
    return getDefaultRolePermissions();
  }

  async updateFromDto(dto: UpdateSystemConfigDto): Promise<void> {
    if (dto.rolePermissions === undefined) {
      return;
    }

    await this.store.upsert('rolePermissions', JSON.stringify(dto.rolePermissions));
    this.cachedRolePermissions = null;
  }

  private mergeWithDefaults(input: RolePermissions): RolePermissions {
    const defaults = getDefaultRolePermissions();
    const merged: RolePermissions = {};

    for (const [role, defaultPermissions] of Object.entries(defaults)) {
      if (role === 'SUPER_ADMIN') {
        merged[role] = [...defaultPermissions];
        continue;
      }

      const configured = Array.isArray(input[role]) ? input[role] : defaultPermissions;
      merged[role] = [...new Set(configured)];
    }

    for (const [role, permissions] of Object.entries(input)) {
      if (merged[role]) {
        continue;
      }

      merged[role] = Array.isArray(permissions) ? [...new Set(permissions)] : [];
    }

    return merged;
  }
}
