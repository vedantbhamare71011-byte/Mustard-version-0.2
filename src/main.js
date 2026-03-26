/**
 * Mustard — Virtual Hotel Tour
 * Powered by Photo Sphere Viewer + VirtualTourPlugin + DollhouseMode
 *
 * Flow:
 *   User uploads N equirectangular images
 *   → Each becomes a PSV "node" (360° sphere, rendered internally by PSV/Three.js)
 *   → Nodes are linked in a ring via VirtualTourPlugin links
 *   → Navigation arrows appear at floor level inside each panorama
 *   → GalleryPlugin shows a bottom strip of all rooms
 *   → CompassPlugin shows orientation needle
 *   → Dollhouse Mode: view all rooms as 3D spheres, drag to rearrange
 *   → Marker Mode: place markers in the 360° panoramic view (exact yaw/pitch),
 *       visible in both the panoramic view and the dollhouse 3D view
 */

import { Viewer } from '@photo-sphere-viewer/core';
import { VirtualTourPlugin } from '@photo-sphere-viewer/virtual-tour-plugin';
import { GalleryPlugin } from '@photo-sphere-viewer/gallery-plugin';
import { CompassPlugin } from '@photo-sphere-viewer/compass-plugin';
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import DollhouseMode from './core/DollhouseMode.js';
import MarkerPopup from './ui/MarkerPopup.js';

// PSV CSS
import '@photo-sphere-viewer/core/index.css';
import '@photo-sphere-viewer/virtual-tour-plugin/index.css';
import '@photo-sphere-viewer/gallery-plugin/index.css';
import '@photo-sphere-viewer/compass-plugin/index.css';
import '@photo-sphere-viewer/markers-plugin/index.css';

// ─── DOM ─────────────────────────────────────────────────────────
const uploadScreen = document.getElementById('upload-screen');
const tourScreen = document.getElementById('tour-screen');
const fileInput = document.getElementById('file-input');
const fileInputAdd = document.getElementById('file-input-add');
const dropZone = document.getElementById('drop-zone');
const roomLabel = document.getElementById('room-label');
const dollhouseBtn = document.getElementById('dollhouse-btn');
const markerModeBtn = document.getElementById('marker-mode-btn');
const dollhouseContainer = document.getElementById('dollhouse-container');
const markerPopupContainer = document.getElementById('marker-popup-container');

// ─── State ───────────────────────────────────────────────────────
let viewer = null;
let tourPlugin = null;
let markersPlugin = null;
let dollhouse = null;
let markerPopup = null;
let nodes = [];   // PSV node objects
let currentMode = 'tour'; // 'tour' | 'dollhouse'
let psvMarkerMode = false; // whether placement mode is active in the panoramic view

// ─── Boot ────────────────────────────────────────────────────────
window.addEventListener('DOMContentLoaded', () => {
    fileInput.addEventListener('change', e => handleFiles(e.target.files));
    fileInputAdd.addEventListener('change', e => handleFiles(e.target.files));

    dropZone.addEventListener('dragover', e => { e.preventDefault(); dropZone.classList.add('dragover'); });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
    dropZone.addEventListener('drop', e => {
        e.preventDefault();
        dropZone.classList.remove('dragover');
        handleFiles(e.dataTransfer.files);
    });

    // Dollhouse toggle
    dollhouseBtn.addEventListener('click', () => {
        if (currentMode === 'tour') {
            switchToDollhouse();
        } else {
            switchToTour();
        }
    });

    // Marker mode toggle — only works in panoramic (tour) view
    markerModeBtn.addEventListener('click', () => {
        if (!viewer || currentMode !== 'tour') return;
        _togglePsvMarkerMode();
    });
});

// ─── File Handling ───────────────────────────────────────────────
function handleFiles(files) {
    if (!files?.length) return;
    const imgs = Array.from(files).filter(f => f.type.startsWith('image/'));
    if (!imgs.length) return;

    const newNodes = imgs.map((file, i) => {
        const id = 'n' + Date.now() + i;
        const name = file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');
        const url = URL.createObjectURL(file);
        const thumb = url; // reuse blob URL for thumbnail
        return { id, name, panorama: url, thumbnail: thumb, links: [], _blobUrl: url };
    });

    nodes = [...nodes, ...newNodes];
    buildLinks();

    if (!viewer) {
        initViewer();
    } else {
        // Update the tour with new nodes
        tourPlugin.setNodes(nodes);
        tourPlugin.setCurrentNode(newNodes[0].id);
    }

    // Add to dollhouse
    newNodes.forEach(n => {
        if (dollhouse) {
            dollhouse.addSphere(n.id, n.name, n._blobUrl);
        }
    });
}

// ─── Auto-links (ring topology) ──────────────────────────────────
function buildLinks() {
    const n = nodes.length;
    nodes.forEach((node, i) => {
        node.links = [];
        if (n < 2) return;

        const nextIdx = (i + 1) % n;
        const prevIdx = (i - 1 + n) % n;

        // Forward link — arrow at yaw=0 (straight ahead)
        node.links.push({
            nodeId: nodes[nextIdx].id,
            position: { yaw: 0, pitch: -0.3 }, // straight, floor level
        });

        // Back link only if more than 2 nodes
        if (n > 2) {
            node.links.push({
                nodeId: nodes[prevIdx].id,
                position: { yaw: Math.PI, pitch: -0.3 }, // behind, floor level
            });
        }
    });
}

// ─── PSV Init ────────────────────────────────────────────────────
function initViewer() {
    uploadScreen.classList.add('hidden');
    tourScreen.classList.remove('hidden');

    // Wait for DOM layout so container dimensions are accurate (prevents WebGL crash)
    setTimeout(() => {
        viewer = new Viewer({
            container: 'viewer',
            loadingImg: null,
            touchmoveTwoFingers: false,
            mousewheelCtrlKey: false,
            defaultZoomLvl: 0,
            navbar: false, // We control the UI ourselves

            plugins: [
                [VirtualTourPlugin, {
                    nodes,
                    startNodeId: nodes[0].id,
                    transitionOptions: {
                        speed: 1200,
                        effect: 'black',
                        rotation: true,
                    },
                    arrowStyle: {
                        color: 0xffffff,
                        hoverColor: 0xcccccc,
                        outlineColor: 0x000000,
                        scale: [0.8, 1.2],
                    },
                }],
                [MarkersPlugin, {}],
                [GalleryPlugin, {
                    thumbnailSize: { width: 100, height: 60 },
                    visibleOnLoad: false,
                }],
                [CompassPlugin, {
                    size: '60px',
                    position: 'bottom right',
                }],
            ],
        });

        // Keep refs
        tourPlugin = viewer.getPlugin(VirtualTourPlugin);
        markersPlugin = viewer.getPlugin(MarkersPlugin);

        // Sync room label on node change; also re-render markers for the new node
        tourPlugin.addEventListener('node-changed', ({ node }) => {
            roomLabel.textContent = node.name || node.id;
            _syncMarkersToViewer(node.id);
        });

        // Set initial label
        roomLabel.textContent = nodes[0].name;

        // Init dollhouse
        initDollhouse();

        // Wire up PSV marker click → edit popup
        _setupPsvMarkerClickHandler();

        // PSV click → place marker when in marker mode
        viewer.addEventListener('click', (e) => {
            if (!psvMarkerMode) return;
            const currentNodeId = tourPlugin.getCurrentNode()?.id;
            if (!currentNodeId || !dollhouse) return;

            const { yaw, pitch } = e.data;

            // Unique ID
            const markerId = 'marker_psv_' + Date.now();

            // Convert yaw/pitch → local 3D coords for the dollhouse sprite
            const sphere = dollhouse.spheres.find(s => s.id === currentNodeId);
            const r = sphere ? sphere.radius : 350;
            const lx = r * Math.sin(yaw) * Math.cos(pitch);
            const ly = r * Math.sin(pitch);
            const lz = r * Math.cos(yaw) * Math.cos(pitch);
            const localPosition = { x: lx, y: ly, z: lz };

            // Register in the dollhouse data model (creates 3D sprite + dollhouse label)
            dollhouse.addMarkerDirect(currentNodeId, markerId, localPosition);

            // Add immediately to PSV as placeholder pin
            try {
                markersPlugin.addMarker({
                    id: markerId,
                    position: { yaw, pitch },
                    html: '<div class="marker-label-3d">📍</div>',
                    anchor: 'bottom center',
                    data: { nodeId: currentNodeId, yaw, pitch, linkUrl: '', imageUrl: '', notes: '' },
                });
            } catch (err) { console.warn('PSV addMarker:', err); }

            // Open popup to fill in the details
            markerPopup.open({
                markerId,
                sphereId: currentNodeId,
                localPosition,
                label: '',
                linkUrl: '',
                imageUrl: '',
                notes: '',
                isNew: true,
            });

            // Exit marker mode once placed
            _togglePsvMarkerMode(false);
        });

        // ESC cancels marker mode
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && psvMarkerMode) _togglePsvMarkerMode(false);
        });

        // Show marker button now that viewer exists
        markerModeBtn.classList.remove('hidden');

    }, 50);
}

// ─── Dollhouse Init ─────────────────────────────────────────────
function initDollhouse() {
    dollhouse = new DollhouseMode(dollhouseContainer);

    // Add all existing nodes
    nodes.forEach(n => {
        dollhouse.addSphere(n.id, n.name, n._blobUrl);
    });

    // When user clicks a sphere in dollhouse, switch to that room
    dollhouse.onSphereClick = (nodeId) => {
        switchToTour(nodeId);
    };

    // Marker popup (shared between PSV and dollhouse views)
    markerPopup = new MarkerPopup(markerPopupContainer);

    markerPopup.onSave = (data) => {
        dollhouse.updateMarker(data.sphereId, data.markerId, {
            label: data.label,
            linkUrl: data.linkUrl,
            imageUrl: data.imageUrl,
            notes: data.notes,
        });
        // Re-sync to PSV so the label updates in the panoramic view too
        _syncMarkersToViewer(data.sphereId);
    };

    markerPopup.onDelete = (markerId, sphereId) => {
        dollhouse.removeMarker(sphereId, markerId);
        // Remove from PSV as well
        try { markersPlugin.removeMarker(markerId); } catch (_) { /* already gone */ }
    };
}

// ─── PSV Marker click → edit popup ───────────────────────────────
function _setupPsvMarkerClickHandler() {
    markersPlugin.addEventListener('select-marker', ({ marker }) => {
        // If we're in placement mode, ignore — the click handler places a new marker
        if (psvMarkerMode) return;

        const data = marker.data || {};
        const nodeId = data.nodeId || tourPlugin.getCurrentNode()?.id;
        const sphere = dollhouse?.spheres.find(s => s.id === nodeId);
        const markerData = sphere?.markers.find(m => m.markerId === marker.id);
        if (!markerData) return;

        markerPopup.open({
            markerId: marker.id,
            sphereId: nodeId,
            localPosition: {
                x: markerData.localPosition.x,
                y: markerData.localPosition.y,
                z: markerData.localPosition.z,
            },
            label: markerData.label,
            linkUrl: markerData.linkUrl,
            imageUrl: markerData.imageUrl,
            notes: markerData.notes,
            isNew: false,
        });
    });
}

// ─── PSV Marker Mode toggle ───────────────────────────────────────
let _psvTooltipEl = null;

function _togglePsvMarkerMode(forceOff) {
    psvMarkerMode = (forceOff === false) ? false : !psvMarkerMode;
    markerModeBtn.classList.toggle('active', psvMarkerMode);

    // Cursor
    if (viewer) viewer.container.style.cursor = psvMarkerMode ? 'crosshair' : '';

    // Tooltip
    if (!_psvTooltipEl) {
        _psvTooltipEl = document.createElement('div');
        _psvTooltipEl.className = 'marker-mode-tooltip';
        _psvTooltipEl.innerHTML = '📍 Click anywhere in the 360° view to drop a marker · ESC to cancel';
        tourScreen.appendChild(_psvTooltipEl);
    }
    _psvTooltipEl.classList.toggle('visible', psvMarkerMode);
}

// ─── Mode Switching ─────────────────────────────────────────────
function switchToDollhouse() {
    currentMode = 'dollhouse';
    dollhouseBtn.classList.add('active');
    // Hide the marker button while in dollhouse (markers are placed in panoramic view)
    markerModeBtn.classList.add('hidden');
    if (psvMarkerMode) _togglePsvMarkerMode(false);
    roomLabel.textContent = 'Dollhouse View';

    // Hide PSV viewer
    const viewerEl = document.getElementById('viewer');
    viewerEl.style.visibility = 'hidden';

    // Show dollhouse
    dollhouse.show();
}

function switchToTour(nodeId) {
    currentMode = 'tour';
    dollhouseBtn.classList.remove('active');
    // Restore marker button in panoramic view
    markerModeBtn.classList.remove('hidden');

    // Hide dollhouse
    dollhouse.hide();

    // Show PSV viewer
    const viewerEl = document.getElementById('viewer');
    viewerEl.style.visibility = 'visible';

    // Navigate to the specific node if provided
    if (nodeId && tourPlugin) {
        tourPlugin.setCurrentNode(nodeId);
    }

    // Update room label
    if (tourPlugin) {
        const currentNode = nodes.find(n => n.id === (nodeId || nodes[0]?.id));
        if (currentNode) {
            roomLabel.textContent = currentNode.name || currentNode.id;
        }
    }

    // Sync markers to the PSV viewer
    const activeNodeId = nodeId || nodes[0]?.id;
    if (activeNodeId) {
        _syncMarkersToViewer(activeNodeId);
    }
}

// ─── Sync dollhouse markers → PSV MarkersPlugin ───────────────────
function _syncMarkersToViewer(nodeId) {
    if (!markersPlugin || !dollhouse) return;

    markersPlugin.clearMarkers();

    const markers = dollhouse.getMarkers(nodeId);
    if (!markers.length) return;

    markers.forEach(m => {
        // Convert local 3D → yaw/pitch for PSV
        const lx = m.localPosition.x;
        const ly = m.localPosition.y;
        const lz = m.localPosition.z;
        const len = Math.sqrt(lx * lx + ly * ly + lz * lz) || 1;
        const pitch = Math.asin(ly / len);
        const yaw   = Math.atan2(lx, lz);

        const displayText = m.label || '📍';
        const hasLink = m.linkUrl && m.linkUrl.length > 0;

        try {
            markersPlugin.addMarker({
                id: m.markerId,
                position: { yaw, pitch },
                html: `<div class="marker-label-3d" style="cursor:${hasLink ? 'pointer' : 'default'}">${displayText}</div>`,
                anchor: 'bottom center',
                tooltip: m.notes || undefined,
                data: { nodeId, yaw, pitch, linkUrl: m.linkUrl, imageUrl: m.imageUrl, notes: m.notes },
            });
        } catch (e) {
            console.warn('Failed to add PSV marker:', e);
        }
    });
}
