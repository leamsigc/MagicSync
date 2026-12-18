import type { FabricObject, FabricObjectProps, ObjectEvents, SerializedObjectProps, ActiveSelection } from 'fabric';
import { Canvas, util } from 'fabric';
import { BaseFabricPlugin, FabricEditor } from '../FabricEditor';

export class ClipboardPlugin extends BaseFabricPlugin {
    static readonly pluginName = 'clipboard';
    override readonly pluginName = 'clipboard';

    private _clipboard: FabricObject | null = null;

    override readonly exposedMethods = [
        'copy',
        'cut',
        'paste',
        'clone'
    ];

    protected init() { }

    private assignFreshId(obj: FabricObject) {
        (obj as FabricObject & { id?: string }).id =
            `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
    }

    async copy() {
        if (this.canvas) {
            const activeObject = this.canvas.getActiveObject();
            if (activeObject) {
                this._clipboard = await activeObject.clone();
            }
        }
    }

    async cut() {
        await this.copy();
        if (!this.canvas) return;
        const activeObjects = this.canvas.getActiveObjects();
        activeObjects.forEach(obj => this.canvas?.remove(obj));
        this.canvas.discardActiveObject();
        this.canvas.requestRenderAll();
    }

    async paste() {
        if (this.canvas && this._clipboard) {
            const clonedObj = await this._clipboard.clone();
            this.assignFreshId(clonedObj);
            this.canvas.discardActiveObject();
            clonedObj.set({
                left: clonedObj.left! + 10,
                top: clonedObj.top! + 10,
                evented: true,
            });
            if (clonedObj.type === 'activeSelection') {
                // activeSelection needs to be added to canvas differently
                const activeSelection = clonedObj as ActiveSelection;
                activeSelection.canvas = this.canvas;
                // Use _objects property to iterate through selection objects
                activeSelection._objects.forEach((obj: FabricObject<Partial<FabricObjectProps>, SerializedObjectProps, ObjectEvents>) => {
                    this.assignFreshId(obj);
                    this.canvas?.add(obj);
                });
                activeSelection.setCoords();
            } else {
                this.canvas.add(clonedObj);
            }
            this._clipboard.set({
                left: this._clipboard.left! + 10,
                top: this._clipboard.top! + 10,
            });
            this.canvas.setActiveObject(clonedObj);
            this.canvas.requestRenderAll();
        }
    }

    async clone() {
        if (this.canvas) {
            const activeObject = this.canvas.getActiveObject();
            if (activeObject) {
                const clonedObj = await activeObject.clone();
                this.assignFreshId(clonedObj);
                clonedObj.set({
                    left: clonedObj.left! + 10,
                    top: clonedObj.top! + 10,
                });
                this.canvas.add(clonedObj);
                this.canvas.setActiveObject(clonedObj);
                this.canvas.requestRenderAll();
            }
        }
    }
}
