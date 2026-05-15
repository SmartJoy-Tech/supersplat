/**
 * SpatialEditor v1 adapter — exposes SuperSplat to the HomeSplat business
 * Shell via window.postMessage. Activated only when the page is loaded
 * with `?spatial=1` (set by the Shell when it embeds us in an iframe).
 *
 * Protocol spec: homesplat/docs/spatial-editor-protocol-v1.md
 * Wire types:    ./spatial-editor-protocol.ts
 *
 * Architectural constraint (locked by project memory):
 *   This adapter is the ONLY place where SuperSplat knows about HomeSplat.
 *   No business logic (BOM, product library, sharing) belongs here.
 */

import { Quat } from 'playcanvas';

import { ElementType } from './element';
import type { Events } from './events';
import type { Scene } from './scene';
import type { Splat } from './splat';
import {
    PROTOCOL_VERSION,
    type CameraPose,
    type EditorMode,
    type LoadParams,
    type LoadResult,
    type MethodName,
    type PlaceObjectParams,
    type PlaceObjectResult,
    type ProtocolError,
    type ScreenshotOptions,
    type ScreenshotResult,
    type SetModeParams,
    type SetModeResult,
} from './spatial-editor-protocol';

const READONLY_STYLE_ID = 'spatial-editor-readonly-style';
const READONLY_CSS = `
#tools-container,
#toolbar,
.toolbar,
.menu-panel,
#bottom-toolbar { display: none !important; }
`;

const SUPPORTED: MethodName[] = [
    'load',
    'setMode',
    // 'placeObject' is intentionally absent until W3 ProxyBoxElement lands —
    // Shell will fall back gracefully via supportedMethods checks.
    'getCameraPose',
    'screenshot'
];

const enabled = () => new URLSearchParams(window.location.search).get('spatial') === '1';

const fail = (code: ProtocolError['code'], message: string, details?: unknown): ProtocolError => {
    return { code, message, details };
};

const applyMode = (mode: EditorMode) => {
    const existing = document.getElementById(READONLY_STYLE_ID) as HTMLStyleElement | null;
    if (mode === 'readonly') {
        if (!existing) {
            const style = document.createElement('style');
            style.id = READONLY_STYLE_ID;
            style.textContent = READONLY_CSS;
            document.head.appendChild(style);
        }
    } else if (existing) {
        existing.remove();
    }
};

const quatToArray = (q: { x: number; y: number; z: number; w: number }) => {
    return [q.x, q.y, q.z, q.w] as [number, number, number, number];
};

const dispatch = async (scene: Scene, events: Events, method: MethodName, params: unknown): Promise<unknown> => {
    switch (method) {
        case 'load': {
            const p = (params ?? {}) as LoadParams;
            if (!p || typeof p.plyUrl !== 'string') {
                throw fail('INVALID_PARAMS', 'plyUrl required');
            }
            const filename = p.plyUrl.split('?')[0].split('/').pop() || 'scene.ply';
            try {
                await events.invoke('import', [{ filename, url: p.plyUrl }]);
            } catch (err) {
                throw fail('LOAD_FAILED', String(err));
            }
            // BoundingBox of the scene after import
            const bb = scene.bound;
            const min = bb.getMin();
            const max = bb.getMax();
            const splats = scene.getElementsByType(ElementType.splat) as Splat[];
            const splatCount = splats.reduce((acc, s) => acc + (s.numSplats ?? 0), 0);

            const result: LoadResult = {
                sceneId: crypto.randomUUID(),
                boundingBox: {
                    min: [min.x, min.y, min.z],
                    max: [max.x, max.y, max.z]
                },
                splatCount
            };
            return result;
        }

        case 'setMode': {
            const p = (params ?? {}) as SetModeParams;
            if (p?.mode !== 'edit' && p?.mode !== 'readonly') {
                throw fail('INVALID_PARAMS', 'mode must be edit|readonly');
            }
            applyMode(p.mode);
            const result: SetModeResult = { mode: p.mode };
            return result;
        }

        case 'getCameraPose': {
            const cam = scene.camera;
            const entity = cam.mainCamera;
            const worldRot = new Quat();
            worldRot.setFromMat4(entity.getWorldTransform());
            const pos = entity.getPosition();
            const result: CameraPose = {
                position: [pos.x, pos.y, pos.z],
                rotation: quatToArray(worldRot),
                fov: cam.fov,
                aspect: scene.targetSize.width / Math.max(scene.targetSize.height, 1),
                near: cam.near,
                far: cam.far,
                viewport: { ...scene.targetSize }
            };
            return result;
        }

        case 'screenshot': {
            const opts = (params ?? {}) as ScreenshotOptions;
            const width = Math.max(1, Math.floor(opts.width ?? scene.targetSize.width));
            const height = Math.max(1, Math.floor(opts.height ?? scene.targetSize.height));
            const format = opts.format === 'jpeg' ? 'image/jpeg' : 'image/png';

            const pixels = (await events.invoke('render.offscreen', width, height)) as Uint8Array;

            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) throw fail('INTERNAL', '2d context unavailable');
            const image = ctx.createImageData(width, height);
            image.data.set(pixels);
            ctx.putImageData(image, 0, 0);
            const result: ScreenshotResult = { dataUrl: canvas.toDataURL(format) };
            return result;
        }

        case 'placeObject': {
            const _p = params as PlaceObjectParams;
            void _p;
            throw fail('INTERNAL', 'placeObject not implemented in MVP — W3 adds ProxyBoxElement');
        }

        default:
            throw fail('METHOD_NOT_FOUND', `no handler for ${String(method)}`);
    }
};

const registerSpatialEditorAdapter = (events: Events, scene: Scene) => {
    if (!enabled()) return;

    let parentOrigin: string | null = null;

    const send = (message: unknown) => {
        const target = parentOrigin ?? '*';
        window.parent.postMessage(message, target);
    };

    window.addEventListener('message', (ev: MessageEvent) => {
        if (ev.source !== window.parent) return;
        if (!parentOrigin) parentOrigin = ev.origin;
        if (ev.origin !== parentOrigin) return;

        const msg = ev.data as { id?: unknown; kind?: unknown; method?: unknown; params?: unknown } | null;
        if (!msg || msg.kind !== 'request' || typeof msg.method !== 'string' || typeof msg.id !== 'string') {
            return;
        }
        const id = msg.id;
        const method = msg.method as MethodName;

        Promise.resolve()
            .then(() => dispatch(scene, events, method, msg.params))
            .then((result) => {
                send({ id, kind: 'response', method, result });
            })
            .catch((err: ProtocolError | unknown) => {
                const error: ProtocolError =
                    err && typeof err === 'object' && (err as ProtocolError).code
                        ? (err as ProtocolError)
                        : { code: 'INTERNAL', message: String(err) };
                send({ id, kind: 'response', method, error });
            });
    });

    // Announce readiness. We let the page finish initial paint so the Shell
    // listener is already attached, then post once.
    requestAnimationFrame(() => {
        send({
            kind: 'event',
            method: 'editor.ready',
            params: { protocolVersion: PROTOCOL_VERSION, supportedMethods: SUPPORTED }
        });
    });

    // Apply initial mode from query string (?mode=edit|readonly).
    const initialMode = new URLSearchParams(window.location.search).get('mode');
    if (initialMode === 'readonly') applyMode('readonly');
};

export { registerSpatialEditorAdapter };
