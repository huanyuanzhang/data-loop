import {
  SaveNewLayoutParams,
  UpdateLayoutRequest,
  UpdateLayoutResponse,
} from "@lichtblick/suite-base/api/layouts/types";
import {
  IRemoteLayoutStorage,
  RemoteLayout,
} from "@lichtblick/suite-base/services/IRemoteLayoutStorage";
import { DeepWayHttpService } from "@lichtblick/suite-base/services/http/DeepWayHttpService";
import { LayoutID, LayoutData } from "@lichtblick/suite-base/context/CurrentLayoutContext";
import { ISO8601Timestamp, LayoutPermission } from "@lichtblick/suite-base/services/ILayoutStorage";

// ── API DTO ──────────────────────────────────────────────

interface LayoutRecord {
  id: number;
  configName: string;
  configType: "SYSTEM" | "PERSONAL" | "PRESET" | "BAG";
  configJson: string;
  createBy: string;
  createTime: string;
  updateTime: string;
  bagName: string | null;
}

interface PaginatedData<T> {
  records: T[];
  total: number;
  size: number;
  current: number;
  pages: number;
}

// ── 映射 ──────────────────────────────────────────────────

function configTypeToPermission(configType: string): LayoutPermission {
  switch (configType) {
    case "SYSTEM":
      return "ORG_READ";
    case "PRESET":
      return "ORG_WRITE";
    case "BAG":
      return "BAG";
    case "PERSONAL":
    default:
      return "CREATOR_WRITE";
  }
}

function permissionToConfigType(permission: LayoutPermission): string {
  switch (permission) {
    case "ORG_READ":
      return "SYSTEM";
    case "ORG_WRITE":
      return "PRESET";
    case "BAG":
      return "BAG";
    case "CREATOR_WRITE":
    default:
      return "PERSONAL";
  }
}

function recordToRemoteLayout(record: LayoutRecord): RemoteLayout {
  return {
    id: record.id.toString() as LayoutID,
    externalId: record.id.toString(),
    name: record.configName,
    permission: configTypeToPermission(record.configType),
    data: JSON.parse(record.configJson) as LayoutData,
    savedAt: record.updateTime as ISO8601Timestamp,
    bagName: record.bagName ?? undefined,
  };
}

/** DeepWayLayoutStorage 组件 */
export class DeepWayLayoutStorage implements IRemoteLayoutStorage {
  readonly workspace: string;
  private readonly userId: string;
  private readonly http: DeepWayHttpService;

  public constructor(userId: string) {
    this.userId = userId;
    this.workspace = userId;
    this.http = new DeepWayHttpService();
  }

  public async getLayouts(bagName?: string): Promise<readonly RemoteLayout[]> {
    const body: Record<string, unknown> = {
      userId: this.userId,
      page: 1,
      size: 100,
    };
    if (bagName) {
      body.bagName = bagName;
    }
    const result = await this.http.post<PaginatedData<LayoutRecord>>("/list", body);
    return (result.records ?? []).map(recordToRemoteLayout);
  }

  public async getLayout(id: LayoutID): Promise<RemoteLayout | undefined> {
    const layouts = await this.getLayouts();
    return layouts.find((l) => l.id === id);
  }

  public async saveNewLayout(params: SaveNewLayoutParams): Promise<RemoteLayout> {
    const configJson = JSON.stringify(params.data);
    const configType = permissionToConfigType(params.permission);

    const body: Record<string, unknown> = {
      userId: this.userId,
      configName: params.name,
      configType,
      configJson,
    };
    if (params.bagName) {
      body.bagName = params.bagName;
    }

    const serverId = await this.http.post<number>("/save", body);

    return {
      id: params.id,
      externalId: serverId.toString(),
      name: params.name,
      permission: params.permission,
      data: params.data,
      savedAt: new Date().toISOString() as ISO8601Timestamp,
      bagName: params.bagName,
    };
  }

  public async updateLayout(params: UpdateLayoutRequest): Promise<UpdateLayoutResponse> {
    const configJson = params.data != undefined ? JSON.stringify(params.data) : undefined;

    const body: Record<string, unknown> = {
      userId: this.userId,
      id: Number(params.externalId),
      configName: params.name,
      configType: params.permission != undefined
        ? permissionToConfigType(params.permission)
        : undefined,
      configJson,
    };
    if (params.bagName) {
      body.bagName = params.bagName;
    }

    try {
      await this.http.post<null>("/update", body);
      return {
        status: "success",
        newLayout: {
          id: params.id,
          externalId: params.externalId,
          name: params.name ?? "",
          permission: params.permission ?? "CREATOR_WRITE",
          data: params.data ?? ({} as LayoutData),
          savedAt: new Date().toISOString() as ISO8601Timestamp,
          bagName: params.bagName,
        },
      };
    } catch {
      return { status: "conflict" };
    }
  }

  public async deleteLayout(id: string): Promise<boolean> {
    try {
      await this.http.post<null>("/delete", {
        userId: this.userId,
        id: Number(id),
      });
      return true;
    } catch {
      return false;
    }
  }
}