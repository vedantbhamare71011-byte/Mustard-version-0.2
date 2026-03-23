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
 */

import { Viewer } from '@photo-sphere-viewer/core';
import { VirtualTourPlugin } from '@photo-sphere-viewer/virtual-tour-plugin';
import { GalleryPlugin } from '@photo-sphere-viewer/gallery-plugin';
import { CompassPlugin } from '@photo-sphere-viewer/compass-plugin';
import DollhouseMode from './core/DollhouseMode.js';

// PSV CSS
import '@photo-sphere-viewer/core/index.css';
import '@photo-sphere-viewer/virtual-tour-plugin/index.css';
import '@photo-sphere-viewer/gallery-plugin/index.css';
import '@photo-sphere-viewer/compass-plugin/index.css';

// ─── DOM ─────────────────────────────────────────────────────────
const uploadScreen = document.getElementById('upload-screen');
const tourScreen = document.getElementById('tour-screen');
const fileInput = document.getElementById('file-input');
const fileInputAdd = document.getElementById('file-input-add');
const dropZone = document.getElementById('drop-zone');
const roomLabel = document.getElementById('room-label');
const dollhouseBtn = document.getElementById('dollhouse-btn');
const dollhouseContainer = document.getElementById('dollhouse-container');

// ─── State ───────────────────────────────────────────────────────
let viewer = null;
let tourPlugin = null;
let dollhouse = null;
let nodes = [];   // PSV node objects
let currentMode = 'tour'; // 'tour' | 'dollhouse'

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

        // Sync room label on node change
        tourPlugin.addEventListener('node-changed', ({ node }) => {
            roomLabel.textContent = node.name || node.id;
        });

        // Set initial label
        roomLabel.textContent = nodes[0].name;

        // Init dollhouse
        initDollhouse();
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
}

// ─── Mode Switching ─────────────────────────────────────────────
function switchToDollhouse() {
    currentMode = 'dollhouse';
    dollhouseBtn.classList.add('active');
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
}
