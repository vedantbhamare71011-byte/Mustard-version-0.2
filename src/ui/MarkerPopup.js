/**
 * MarkerPopup — Floating popup for viewing/editing marker data.
 * Shows local 3D coordinates and lets users attach label, link, image, notes.
 */
export default class MarkerPopup {
    constructor(container) {
        this.container = container;
        this.onSave = null;   // (markerData) => void
        this.onDelete = null; // (markerId) => void
        this.onClose = null;  // () => void
        this._currentData = null;

        // Build DOM
        this.overlay = document.createElement('div');
        this.overlay.className = 'marker-popup-overlay';
        this.overlay.addEventListener('click', (e) => {
            if (e.target === this.overlay) this.close();
        });

        this.popup = document.createElement('div');
        this.popup.className = 'marker-popup';
        this.popup.innerHTML = `
            <div class="marker-popup-header">
                <span class="marker-popup-title">📍 Marker Details</span>
                <button class="marker-popup-close" title="Close">&times;</button>
            </div>
            <div class="marker-popup-coords">
                <span class="marker-popup-coords-label">Local Coordinates</span>
                <div class="marker-popup-coords-values">
                    <span class="coord-axis">X: <span class="coord-val" id="mp-coord-x">0.00</span></span>
                    <span class="coord-axis">Y: <span class="coord-val" id="mp-coord-y">0.00</span></span>
                    <span class="coord-axis">Z: <span class="coord-val" id="mp-coord-z">0.00</span></span>
                </div>
            </div>
            <div class="marker-popup-body">
                <div class="marker-popup-field">
                    <label for="mp-label">Label</label>
                    <input type="text" id="mp-label" placeholder="e.g. Pavilion 2, Book a Table…" />
                </div>
                <div class="marker-popup-field">
                    <label for="mp-link">Link URL</label>
                    <input type="url" id="mp-link" placeholder="https://example.com" />
                </div>
                <div class="marker-popup-field">
                    <label for="mp-image">Image URL</label>
                    <input type="url" id="mp-image" placeholder="https://example.com/image.jpg" />
                </div>
                <div class="marker-popup-field">
                    <label for="mp-notes">Notes</label>
                    <textarea id="mp-notes" rows="3" placeholder="Add any notes…"></textarea>
                </div>
            </div>
            <div class="marker-popup-footer">
                <button class="marker-popup-btn marker-popup-btn-delete" id="mp-delete-btn">Delete</button>
                <div class="marker-popup-footer-right">
                    <button class="marker-popup-btn marker-popup-btn-cancel" id="mp-cancel-btn">Cancel</button>
                    <button class="marker-popup-btn marker-popup-btn-save" id="mp-save-btn">Save</button>
                </div>
            </div>
        `;

        this.overlay.appendChild(this.popup);
        this.container.appendChild(this.overlay);

        // Bind buttons
        this.popup.querySelector('.marker-popup-close').addEventListener('click', () => this.close());
        this.popup.querySelector('#mp-cancel-btn').addEventListener('click', () => this.close());
        this.popup.querySelector('#mp-save-btn').addEventListener('click', () => this._save());
        this.popup.querySelector('#mp-delete-btn').addEventListener('click', () => this._delete());

        // Hidden by default
        this.overlay.style.display = 'none';
    }

    /**
     * Open the popup with marker data.
     * @param {Object} data - { markerId, sphereId, localPosition: {x,y,z}, label, linkUrl, imageUrl, notes, isNew }
     */
    open(data) {
        this._currentData = data;

        // Fill coordinate display
        this.popup.querySelector('#mp-coord-x').textContent = data.localPosition.x.toFixed(2);
        this.popup.querySelector('#mp-coord-y').textContent = data.localPosition.y.toFixed(2);
        this.popup.querySelector('#mp-coord-z').textContent = data.localPosition.z.toFixed(2);

        // Fill fields
        this.popup.querySelector('#mp-label').value = data.label || '';
        this.popup.querySelector('#mp-link').value = data.linkUrl || '';
        this.popup.querySelector('#mp-image').value = data.imageUrl || '';
        this.popup.querySelector('#mp-notes').value = data.notes || '';

        // Show/hide delete button for new markers
        const deleteBtn = this.popup.querySelector('#mp-delete-btn');
        deleteBtn.style.display = data.isNew ? 'none' : 'inline-flex';

        // Show
        this.overlay.style.display = 'flex';

        // Focus label field
        setTimeout(() => {
            this.popup.querySelector('#mp-label').focus();
        }, 100);
    }

    close() {
        this.overlay.style.display = 'none';
        this._currentData = null;
        if (this.onClose) this.onClose();
    }

    _save() {
        if (!this._currentData) return;
        const data = {
            ...this._currentData,
            label: this.popup.querySelector('#mp-label').value.trim(),
            linkUrl: this.popup.querySelector('#mp-link').value.trim(),
            imageUrl: this.popup.querySelector('#mp-image').value.trim(),
            notes: this.popup.querySelector('#mp-notes').value.trim(),
        };
        if (this.onSave) this.onSave(data);
        this.overlay.style.display = 'none';
        this._currentData = null;
    }

    _delete() {
        if (!this._currentData) return;
        if (this.onDelete) {
            this.onDelete(this._currentData.markerId, this._currentData.sphereId);
        }
        this.overlay.style.display = 'none';
        this._currentData = null;
    }

    dispose() {
        this.overlay.remove();
    }
}
