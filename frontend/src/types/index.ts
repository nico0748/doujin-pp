import type { MyCircle } from '../lib/myCircle';

export interface Book {
  id: string;
  title: string;
  author: string;
  isbn?: string;
  type: 'commercial' | 'doujin';
  category?: string;
  ndcCode?: string;
  status: 'owned' | 'lending' | 'borrowed' | 'wishlist' | 'wanted';
  price?: number;
  memo?: string;
  coverUrl?: string;
  circleName?: string;
  /** シリーズ（例: 青春ブタ野郎、ソードアート・オンライン） */
  series?: string;
  /** ジャンル（例: 恋愛、バトル、SF、コメディ） */
  genre?: string;
  tags?: string[];
  createdAt: number;
  updatedAt: number;
}

export type BookStatus = Book['status'];
export type BookType = Book['type'];

export interface DoujinEvent {
  id: string;
  name: string;
  date?: string;   // ISO date string e.g. "2024-12-30"
  budget?: number;
  /** MAP ヘッダーの手動並べ替え順。未設定なら開催日などの自動ソートが使われる */
  order?: number | null;
  /** 色に付けた名前。{ red: '代理購入' } の形。即売会ごとに意味づけできる */
  colorLabels?: Record<string, string> | null;
  /** 自分がサークル参加するときの情報。null / 未設定なら一般参加のみ */
  myCircle?: MyCircle | null;
  createdAt: number;
  updatedAt: number;
}

export interface Circle {
  id: string;
  eventId?: string;
  name: string;
  author: string;
  hall: string;
  block: string;
  number: string;
  order: number;
  status: 'pending' | 'bought' | 'soldout';
  /** 参加日（1 日目 = 1）。未設定は null / undefined */
  day?: number | null;
  /** 重要度。0 = 無印, 1 = 銅, 2 = 銀, 3 = 金 */
  priority?: number;
  /** 色分け用のパレットキー（red, blue, …）。未設定は undefined */
  color?: string | null;
  /** ピンを置いた会場マップのページ（1 始まり）。未設定は 1 ページ目とみなす */
  mapPage?: number | null;
  xUrl?: string;
  menuImageUrl?: string;
  mapX?: number;
  mapY?: number;
  createdAt: number;
  updatedAt: number;
}

export interface VenueMap {
  id: string;
  eventId?: string;
  /** 複数ページ PDF の何ページ目か。1 始まり。単一画像は常に 1 */
  page?: number;
  hall: string;
  imageDataUrl: string;
  generatedSvg?: string;
  createdAt: number;
  updatedAt: number;
}

export type CircleItemOnlineStatus = 'unchecked' | 'available_online' | 'unavailable';

export interface CircleItem {
  id: string;
  circleId: string;
  title: string;
  type: string;
  price: number;
  quantity: number;
  coverUrl?: string;
  status: 'pending' | 'bought' | 'soldout';
  onlineStatus: CircleItemOnlineStatus;
  addedToLibraryBookId?: string | null;
}

export interface EventTemplateVenueMap {
  hall: string;
  imageDataUrl: string;
  generatedSvg: string | null;
}

export interface EventTemplateCircle {
  name: string;
  author: string;
  hall: string;
  block: string;
  number: string;
  order: number;
  xUrl: string | null;
  menuImageUrl: string | null;
  mapX: number | null;
  mapY: number | null;
}

export interface EventTemplateSummary {
  id: string;
  name: string;
  date?: string;
  halls: string[];
  hallCount: number;
  circleCount: number;
  createdAt: number;
}

export interface EventTemplate {
  id: string;
  name: string;
  date?: string;
  venueMaps: EventTemplateVenueMap[];
  circles: EventTemplateCircle[];
  hallCount: number;
  circleCount: number;
  createdAt: number;
}

export type EventTemplateStatus = 'pending' | 'approved' | 'rejected';

export interface EventTemplateAdminView extends EventTemplate {
  status: EventTemplateStatus;
  submittedByUid: string;
  sourceEventId: string | null;
  reviewedByUid: string | null;
  reviewedAt: number | null;
  rejectionReason: string | null;
  updatedAt: number;
}

export interface Faq {
  id: string;
  question: string;
  answer: string;
  order: number;
  createdAt: number;
  updatedAt: number;
}

export type AnnouncementCategory = 'feature' | 'fix' | 'event' | 'info';

export interface Announcement {
  id: string;
  title: string;
  body: string;
  imageUrl?: string | null;
  category: AnnouncementCategory;
  createdAt: number;
  updatedAt: number;
}

export interface Distribution {
  id: string;
  title: string;
  price: number;
  stock: number;
  sold: number;
  coverUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export type {
  Point, Rect, HallArea, BlockNaming,
  Hall, Block, Space, HallConnection, VenueLayout,
} from './venueMap';

export type {
  MapNodeType, MapEdgeType,
  MapNode, MapEdge, VenueGraph,
  PathSegment, PathResult,
} from './pathfinding';

// ── 仲間ボード ───────────────────────────────────────────────

export type BoardEntryStatus = 'pending' | 'bought' | 'soldout';

export interface BoardMember {
  /** ボード内での ID（ユーザーの ID ではない） */
  id: string;
  nickname: string;
  isOwner: boolean;
  joinedAt: number;
}

export interface BoardEntry {
  id: string;
  name: string;
  author: string;
  hall: string;
  block: string;
  number: string;
  day: number | null;
  note: string | null;
  status: BoardEntryStatus;
  /** 担当（BoardMember.id） */
  assigneeId: string | null;
  addedById: string;
  updatedById: string | null;
  /** 自分の買い物リストから追加したときの元サークル（自分が追加したものだけ入る） */
  sourceCircleId: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface BoardSummary {
  id: string;
  name: string;
  date: string | null;
  isOwner: boolean;
  memberCount: number;
  entryCount: number;
  boughtCount: number;
  soldoutCount: number;
  updatedAt: number;
}

export interface BoardDetail {
  id: string;
  name: string;
  code: string;
  date: string | null;
  isOwner: boolean;
  /** 自分の BoardMember.id */
  me: string;
  members: BoardMember[];
  entries: BoardEntry[];
  createdAt: number;
  updatedAt: number;
}

export interface BoardEntryInput {
  name: string;
  author?: string;
  hall?: string;
  block?: string;
  number?: string;
  day?: number | null;
  note?: string | null;
  sourceCircleId?: string | null;
}
