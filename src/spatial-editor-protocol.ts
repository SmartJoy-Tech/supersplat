/**
 * SpatialEditor Protocol v1 — vendored copy.
 *
 * SuperSplat is an independent repo and cannot import `@homesplat/protocol`
 * directly. This file is a verbatim mirror of:
 *   homesplat/packages/protocol/src/index.ts
 *
 * **Do not edit in-place.** Sync from the canonical source whenever the
 * protocol package changes. The spec is frozen at v1; signature drift here
 * silently breaks Shell↔Editor wiring.
 *
 * Reference spec: homesplat/docs/spatial-editor-protocol-v1.md
 */

export const PROTOCOL_VERSION = '1' as const;
export type ProtocolVersion = typeof PROTOCOL_VERSION;

/* ─────────────────────────── Primitives ─────────────────────────── */

export type Vec3 = [number, number, number];
export type Quaternion = [number, number, number, number]; // [x, y, z, w]
export type ColorHex = `#${string}`;

export interface BoundingBox {
    min: Vec3;
    max: Vec3;
}

/* ─────────────────────────── Methods ─────────────────────────── */

export interface LoadParams {
    plyUrl: string;
    scaleHint?: number;
}
export interface LoadResult {
    sceneId: string;
    boundingBox: BoundingBox;
    splatCount: number;
}

export type EditorMode = 'edit' | 'readonly';
export interface SetModeParams { mode: EditorMode; }
export interface SetModeResult { mode: EditorMode; }

export interface PlacementMetadata {
    label: string;
    color: ColorHex;
    opacity: number;
}
export interface PlaceObjectParams {
    id: string;
    position: Vec3;
    rotation: Quaternion;
    size: Vec3;
    metadata?: PlacementMetadata;
}
export interface PlaceObjectResult {
    id: string;
    created: boolean;
}

export interface CameraPose {
    position: Vec3;
    rotation: Quaternion;
    fov: number;
    aspect: number;
    near: number;
    far: number;
    viewport: { width: number; height: number };
}

export interface ScreenshotOptions {
    width?: number;
    height?: number;
    format?: 'png' | 'jpeg';
    includeOverlays?: boolean;
}
export interface ScreenshotResult { dataUrl: string; }

export interface MethodMap {
    load: { params: LoadParams; result: LoadResult };
    setMode: { params: SetModeParams; result: SetModeResult };
    placeObject: { params: PlaceObjectParams; result: PlaceObjectResult };
    getCameraPose: { params: void; result: CameraPose };
    screenshot: { params: ScreenshotOptions | void; result: ScreenshotResult };
}

export type MethodName = keyof MethodMap;

/* ─────────────────────────── Errors ─────────────────────────── */

export type ErrorCode =
    | 'NOT_READY'
    | 'INVALID_PARAMS'
    | 'LOAD_FAILED'
    | 'UNSUPPORTED_FORMAT'
    | 'METHOD_NOT_FOUND'
    | 'INTERNAL';

export interface ProtocolError {
    code: ErrorCode;
    message: string;
    details?: unknown;
}
