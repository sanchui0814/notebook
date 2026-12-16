export type ItemType = 'directory' | 'subdirectory' | 'note';

export interface SnapNode {
  id: string;
  type: ItemType;
  name: string;
}

export interface Item {
  id: string;
  type: ItemType;
  name: string;
  parentId: string | null;
  isDefault: boolean;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  content?: string;
  snap: SnapNode[];
}

export interface LayoutState {
  sidebarW: number;
  listW: number;
  sidebarCollapsed: boolean;
  listCollapsed: boolean;
}

export const DEFAULT_LAYOUT: LayoutState = {
  sidebarW: 248,
  listW: 300,
  sidebarCollapsed: false,
  listCollapsed: false,
};

export const SIDEBAR_BOUNDS: [number, number] = [200, 480];
export const LIST_BOUNDS: [number, number] = [240, 600];
