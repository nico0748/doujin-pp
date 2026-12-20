// 歩行領域抽出・巡回ルートエンジンの公開 API
export type { BinaryImage, RgbaImage, Point, WalkGraph, WalkNode, WalkEdge, WalkNodeKind } from './types';
export {
  extractWalkGraph,
  graphFromWalk,
  preprocessInk,
  percentToGraph,
  graphToPercent,
  DEFAULT_OPTIONS,
  type ExtractOptions,
  type ExtractResult,
} from './pipeline';
export {
  planRoute,
  traceRoute,
  START_ID,
  GOAL_ID,
  type RouteStrategy,
  type RouteStop,
  type PlanOptions,
  type RoutePlan,
  type RouteLeg,
  type TraceOptions,
} from './planRoute';
export {
  encodeMask,
  decodeMask,
  encodeGraph,
  decodeGraph,
  encodeSpaces,
  decodeSpaces,
  type EncodedMask,
  type EncodedGraph,
  type EncodedSpaces,
  type VenueWalkData,
} from './serialize';
export { GraphRouter } from './shortestPath';
export { smoothPath, orthogonalPath, mergeCollinear, lineOfSight, polylineLength, type OrthogonalOptions } from './smooth';
export {
  extractSpaces,
  extractSpacesFromInk,
  orderIsland,
  numberIsland,
  halfAnchor,
  cellsToMask,
  type SpaceCell,
  type Island,
  type Side,
  type SpaceExtractOptions,
  type SpaceExtractResult,
  type NumberingOptions,
} from './spaces';
export {
  buildSpaceIndex,
  parseSpaceNumber,
  normalizeBlock,
  type IslandLabel,
  type IslandLabels,
  type SpaceIndex,
  type SpaceLocation,
  type SpaceNumber,
} from './labels';
