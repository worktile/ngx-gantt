import { DragDrop, DragRef } from '@angular/cdk/drag-drop';
import { effect, ElementRef, inject, Injectable, NgZone, OnDestroy, signal, WritableSignal } from '@angular/core';
import { animationFrameScheduler, fromEvent, interval, merge, Subject, Subscription } from 'rxjs';
import { filter, finalize, takeUntil } from 'rxjs/operators';
import { GanttViewType } from '../../class';
import { GanttItemInternal } from '../../class/item';
import { GanttLinkType } from '../../class/link';
import { GanttDomService } from '../../gantt-dom.service';
import { GanttDragContainer, InBarPosition } from '../../gantt-drag-container';
import { GanttUpper } from '../../gantt-upper';
import { GanttDate } from '../../utils/date';
import {
    AutoScrollHorizontalDirection,
    getAutoScrollSpeedRates,
    getHorizontalScrollDirection,
    isPointerNearClientRect
} from '../../utils/drag-scroll';
import { passiveListenerOptions } from '../../utils/passive-listeners';

/**
 * Proximity, as a ratio to width/height, at which a
 * dragged item will affect the drop container.
 */
const DROP_PROXIMITY_THRESHOLD = 0.05;

const dragMinWidth = 10;
const autoScrollBaseStep = 2;
const activeClass = 'gantt-bar-active';
const dropActiveClass = 'gantt-bar-drop-active';
const singleDropActiveClass = 'gantt-bar-single-drop-active';

function createSvgElement(qualifiedName: string, className: string) {
    const element = document.createElementNS('http://www.w3.org/2000/svg', qualifiedName);
    element.classList.add(className);
    return element;
}

@Injectable()
export class GanttBarDrag implements OnDestroy {
    private dragDrop = inject(DragDrop);
    private dom = inject(GanttDomService);
    private dragContainer = inject(GanttDragContainer);
    private _ngZone = inject(NgZone);

    private ganttUpper: GanttUpper;

    private barElement: HTMLElement;

    private item: WritableSignal<GanttItemInternal> = signal(null);

    private hasMonitorMouseEvent: boolean;

    private get dragDisabled() {
        return !this.item()?.draggable || !this.ganttUpper.draggable();
    }

    private get linkDragDisabled() {
        return !this.item().linkable || !this.ganttUpper.linkable();
    }

    private get barHandleDragMoveAndScrollDistance() {
        return this.barHandleDragMoveDistance + this.dragScrollDistance;
    }

    private get autoScrollStep() {
        return Math.pow(autoScrollBaseStep, this.autoScrollSpeedRates);
    }

    private linkDraggingLine: SVGElement;

    private barDragRef: DragRef;

    private linkDragRefs: DragRef[] = [];

    private barHandleDragRefs: DragRef[] = [];

    private destroy$ = new Subject<void>();

    /** Used to signal to the current auto-scroll sequence when to stop. */
    private stopScrollTimers$ = new Subject<void>();

    /** Whether an animation frame scroll interval is currently active. */
    private scrollIntervalActive = false;

    /** Drag ref of the active drag gesture and its global cancellation subscription. */
    private activeDragRef: DragRef | null = null;

    private dragCancelSubscription: Subscription | null = null;

    /** container element scrollLeft */
    private containerScrollLeft: number;

    /** move distance when drag bar */
    private barDragMoveDistance = 0;

    /** move distance when drag bar handle */
    private barHandleDragMoveDistance = 0;

    /** scrolling state when drag */
    private dragScrolling = false;

    /** dragScrollDistance */
    private dragScrollDistance = 0;

    /** Horizontal direction in which the list is currently scrolling. */
    private _horizontalScrollDirection = AutoScrollHorizontalDirection.NONE;

    /** Record bar days when bar handle drag move. */
    private barHandleDragMoveRecordDiffs: number;

    /** Speed ratio for auto scroll */
    private autoScrollSpeedRates = 1;

    constructor() {
        effect(() => {
            const item: GanttItemInternal = this.item();
            if (item) {
                this.createDrags();
            }
        });
    }

    private createDragRef<T = any>(element: ElementRef<HTMLElement> | HTMLElement): DragRef<T> {
        const dragRef = this.dragDrop.createDrag(element);
        return dragRef;
    }

    private createDragScrollEvent(dragRef: DragRef) {
        return fromEvent(this.dom.mainContainer, 'scroll', passiveListenerOptions).pipe(takeUntil(dragRef.ended));
    }

    private startDragSession(dragRef: DragRef) {
        this.endDragSession();
        this.activeDragRef = dragRef;
        this.dragCancelSubscription = new Subscription();
        this._ngZone.runOutsideAngular(() => {
            const cancelEvents$ = merge(
                fromEvent<Event>(document, 'touchcancel', passiveListenerOptions),
                fromEvent<Event>(document, 'pointercancel', passiveListenerOptions),
                fromEvent<Event>(document, 'lostpointercapture', passiveListenerOptions),
                fromEvent<Event>(window, 'blur'),
                fromEvent<Event>(document, 'visibilitychange').pipe(filter(() => document.visibilityState === 'hidden'))
            );
            this.dragCancelSubscription.add(
                cancelEvents$.subscribe((event) => {
                    if (this.shouldCancelActiveDrag(event)) {
                        this.cancelActiveDrag(event);
                    }
                })
            );
        });
    }

    private endDragSession() {
        this.dragCancelSubscription?.unsubscribe();
        this.dragCancelSubscription = null;
        this.activeDragRef = null;
    }

    private shouldCancelActiveDrag(event: Event): boolean {
        if (event.type === 'blur' || event.type === 'visibilitychange') {
            return true;
        }
        const rootElement = this.activeDragRef?.getRootElement();
        const target = event.target as Node | null;
        if (!rootElement || !target) {
            return true;
        }
        return target === rootElement || rootElement.contains(target);
    }

    private getCancelEvent(event: Event): Event {
        if (event instanceof MouseEvent || event.type.startsWith('touch') || event.type.startsWith('pointer')) {
            return event;
        }
        return new MouseEvent('mouseup', { bubbles: true, cancelable: true });
    }

    private cancelActiveDrag(event: Event) {
        const dragRef = this.activeDragRef;
        if (!dragRef) {
            return;
        }
        if (dragRef.isDragging()) {
            dragRef['_endDragSequence'](this.getCancelEvent(event));
        } else {
            this.stopScrolling();
            this.dragScrolling = false;
            this.clearDraggingStyles();
            this.closeDragBackdrop();
        }
        this.endDragSession();
    }

    private createMouseEvents() {
        if (!this.hasMonitorMouseEvent && (!this.dragDisabled || !this.linkDragDisabled)) {
            this.hasMonitorMouseEvent = true;
            const linkOptions = this.ganttUpper.linkOptions();
            const dropClass =
                linkOptions?.dependencyTypes?.length === 1 && linkOptions?.dependencyTypes[0] === GanttLinkType.fs
                    ? singleDropActiveClass
                    : dropActiveClass;

            fromEvent(this.barElement, 'mouseenter', passiveListenerOptions)
                .pipe(takeUntil(this.destroy$))
                .subscribe(() => {
                    if (this.dragContainer.linkDraggingId && this.dragContainer.linkDraggingId !== this.item().id) {
                        if (!this.linkDragDisabled) {
                            this.barElement.classList.add(dropClass);
                            this.dragContainer.emitLinkDragEntered({
                                item: this.item(),
                                element: this.barElement
                            });
                        }
                    } else {
                        if (!this.dragDisabled || !this.linkDragDisabled) {
                            this.barElement.classList.add(activeClass);
                        }
                    }
                });

            fromEvent(this.barElement, 'mouseleave', passiveListenerOptions)
                .pipe(takeUntil(this.destroy$))
                .subscribe(() => {
                    if (!this.dragContainer.linkDraggingId) {
                        this.barElement.classList.remove(activeClass);
                    } else {
                        this.dragContainer.emitLinkDragLeaved();
                    }
                    this.barElement.classList.remove(dropClass);
                });
        }
    }

    private createBarDrag() {
        const dragRef = this.createDragRef(this.barElement);
        dragRef.disabled = this.dragDisabled;
        dragRef.lockAxis = 'x';
        dragRef.withBoundaryElement(this.dom.mainItems as HTMLElement);
        dragRef.started.subscribe(() => {
            this.startDragSession(dragRef);
            this.setDraggingStyles();
            dragRef.data = {
                start: this.item().start,
                end: this.item().end
            };
            this.containerScrollLeft = this.dom.mainContainer.scrollLeft;
            this.createDragScrollEvent(dragRef).subscribe(() => {
                if (dragRef.isDragging()) {
                    const dragScrollDistance = this.dom.mainContainer.scrollLeft - this.containerScrollLeft;
                    this.dragScrollDistance = dragScrollDistance;
                    dragRef['_boundaryRect'] = this.dom.mainItems.getBoundingClientRect();
                    this.barDragMove();
                }
            });
            this.dragContainer.dragStarted.emit({ item: this.item().origin });
        });

        dragRef.moved.subscribe((event) => {
            this.startScrollingIfNecessary(event.pointerPosition.x, event.pointerPosition.y);
            this.barDragMoveDistance = event.distance.x;
            if (!this.dragScrolling) {
                this.barDragMove();
            }
        });

        dragRef.ended.subscribe((event) => {
            this.endDragSession();
            this.clearDraggingStyles();
            this.closeDragBackdrop();
            event.source.reset();
            event.source.data = null;
            this.stopScrolling();
            this.dragScrolling = false;
            this.dragScrollDistance = 0;
            this.barDragMoveDistance = 0;
            this.item().updateRefs({
                width: this.ganttUpper.view.calculateRangeWidth(this.item().start, this.item().end),
                x: this.ganttUpper.view.getXAtDate(this.item().start),
                y: (this.ganttUpper.styles().rowHeight - this.ganttUpper.styles().barHeight) / 2 - 1
            });
            this.dragContainer.dragEnded.emit({ item: this.item().origin });
        });

        return dragRef;
    }

    private createBarHandleDrags() {
        const dragRefs = [];
        const handles = this.barElement.querySelectorAll<HTMLElement>('.drag-handles .handle');
        handles.forEach((handle, index) => {
            const isBefore = index === 0;
            const dragRef = this.createDragRef(handle);
            dragRef.disabled = this.dragDisabled;
            dragRef.lockAxis = 'x';
            dragRef.withBoundaryElement(this.dom.mainItems as HTMLElement);
            dragRef.started.subscribe(() => {
                this.startDragSession(dragRef);
                this.setDraggingStyles();
                this.containerScrollLeft = this.dom.mainContainer.scrollLeft;
                this.createDragScrollEvent(dragRef).subscribe(() => {
                    if (dragRef.isDragging()) {
                        const dragScrollDistance = this.dom.mainContainer.scrollLeft - this.containerScrollLeft;
                        this.dragScrollDistance = dragScrollDistance;
                        dragRef['_boundaryRect'] = this.dom.mainItems.getBoundingClientRect();

                        if (this.dragScrolling && this.isStartGreaterThanEndWhenBarHandleDragMove(isBefore)) {
                            this.stopScrolling();
                            this.dragScrolling = false;
                        }

                        if (isBefore) {
                            this.barBeforeHandleDragMove();
                        } else {
                            this.barAfterHandleDragMove();
                        }
                    }
                });
                this.dragContainer.dragStarted.emit({ item: this.item().origin });
            });

            dragRef.moved.subscribe((event) => {
                if (this.barHandleDragMoveRecordDiffs && this.barHandleDragMoveRecordDiffs > 0) {
                    this.startScrollingIfNecessary(event.pointerPosition.x, event.pointerPosition.y);
                }
                this.barHandleDragMoveDistance = event.distance.x;
                if (!this.dragScrolling) {
                    if (isBefore) {
                        this.barBeforeHandleDragMove();
                    } else {
                        this.barAfterHandleDragMove();
                    }
                }
            });

            dragRef.ended.subscribe((event) => {
                this.endDragSession();
                this.clearDraggingStyles();
                this.closeDragBackdrop();
                event.source.reset();
                this.stopScrolling();
                this.dragScrolling = false;
                this.dragScrollDistance = 0;
                this.barHandleDragMoveDistance = 0;
                this.item().updateRefs({
                    width: this.ganttUpper.view.calculateRangeWidth(this.item().start, this.item().end),
                    x: this.ganttUpper.view.getXAtDate(this.item().start),
                    y: (this.ganttUpper.styles().rowHeight - this.ganttUpper.styles().barHeight) / 2 - 1
                });
                this.dragContainer.dragEnded.emit({ item: this.item().origin });
            });
            dragRefs.push(dragRef);
        });
        return dragRefs;
    }

    private createLinkHandleDrags() {
        const dragRefs = [];
        const handles = this.barElement.querySelectorAll<HTMLElement>('.link-handles .handle');
        handles.forEach((handle, index) => {
            const isBegin = index === 0;
            const dragRef = this.dragDrop.createDrag(handle);
            dragRef.disabled = this.linkDragDisabled;
            dragRef.withBoundaryElement(this.dom.root as HTMLElement);

            let needsCleanup = false;

            dragRef.beforeStarted.subscribe(() => {
                needsCleanup = true;
                handle.style.pointerEvents = 'none';
                if (this.barDragRef) {
                    this.barDragRef.disabled = true;
                }
                this.createLinkDraggingLine();
                this.dragContainer.emitLinkDragStarted({
                    element: this.barElement,
                    item: this.item(),
                    pos: isBegin ? InBarPosition.start : InBarPosition.finish
                });

                // Fallback: 如果 beforeStarted 触发但 ended 未触发（只点击未移动、触摸取消等），通过释放或取消事件清理
                const cancelEvents$ = merge(
                    fromEvent(document, 'mouseup', passiveListenerOptions),
                    fromEvent(document, 'touchend', passiveListenerOptions),
                    fromEvent(document, 'touchcancel', passiveListenerOptions),
                    fromEvent(document, 'pointercancel', passiveListenerOptions),
                    fromEvent(document, 'lostpointercapture', passiveListenerOptions),
                    fromEvent(window, 'blur'),
                    fromEvent(document, 'visibilitychange').pipe(filter(() => document.visibilityState === 'hidden'))
                ).pipe(takeUntil(this.destroy$), takeUntil(dragRef.started), takeUntil(dragRef.ended));
                const subscription = cancelEvents$.subscribe(() => {
                    if (needsCleanup) {
                        needsCleanup = false;
                        this.cleanupLinkDrag(handle, null, isBegin);
                    }
                    subscription.unsubscribe();
                });
            });

            dragRef.started.subscribe(() => {
                this.startDragSession(dragRef);
                needsCleanup = false;
            });

            dragRef.moved.subscribe(() => {
                const positions = this.calcLinkLinePositions(handle, isBegin);
                this.linkDraggingLine.setAttribute('x1', positions.x1.toString());
                this.linkDraggingLine.setAttribute('y1', positions.y1.toString());
                this.linkDraggingLine.setAttribute('x2', positions.x2.toString());
                this.linkDraggingLine.setAttribute('y2', positions.y2.toString());
            });

            dragRef.ended.subscribe((event) => {
                this.endDragSession();
                needsCleanup = false;
                this.cleanupLinkDrag(handle, event, isBegin);
            });

            dragRefs.push(dragRef);
        });
        return dragRefs;
    }

    private openDragBackdrop(dragElement: HTMLElement, start: GanttDate, end: GanttDate) {
        const dragBackdropElement = this.dom.root.querySelector('.gantt-drag-backdrop') as HTMLElement;
        const dragMaskElement = this.dom.root.querySelector('.gantt-drag-mask') as HTMLElement;
        const rootRect = this.dom.root.getBoundingClientRect();
        const dragRect = dragElement.getBoundingClientRect();
        let left = dragRect.left - rootRect.left - (this.dom.side.clientWidth + 1);
        if (this.dragScrolling) {
            if (this._horizontalScrollDirection === AutoScrollHorizontalDirection.LEFT) {
                left += this.autoScrollStep;
            } else if (this._horizontalScrollDirection === AutoScrollHorizontalDirection.RIGHT) {
                left -= this.autoScrollStep;
            }
        }
        const width = dragRect.right - dragRect.left;

        // Note: updating styles will cause re-layout so we have to place them consistently one by one.
        dragMaskElement.style.left = left + 'px';
        dragMaskElement.style.width = width + 'px';
        dragMaskElement.style.display = 'block';
        dragBackdropElement.style.display = 'block';
        // This will invalidate the layout, but we won't need re-layout, because we set styles previously.
        dragMaskElement.querySelector('.start').innerHTML = start.format(this.ganttUpper.view.options.dragTooltipFormat);
        dragMaskElement.querySelector('.end').innerHTML = end.format(this.ganttUpper.view.options.dragTooltipFormat);
    }

    private closeDragBackdrop() {
        const dragBackdropElement = this.dom.root?.querySelector('.gantt-drag-backdrop') as HTMLElement;
        const dragMaskElement = this.dom.root?.querySelector('.gantt-drag-mask') as HTMLElement;
        if (dragMaskElement) {
            dragMaskElement.style.display = 'none';
        }
        if (dragBackdropElement) {
            dragBackdropElement.style.display = 'none';
        }
    }

    private setDraggingStyles() {
        this.barElement.classList.add('gantt-bar-draggable-drag');
    }

    private clearDraggingStyles() {
        this.barElement.classList.remove('gantt-bar-draggable-drag');
    }

    private barDragMove() {
        const { start: originStart, end: originEnd } = this.barDragRef.data;

        // 获取原始开始和结束日期在当前可见时间轴上的索引差值,用于计算新的结束日期
        const indexOffset = this.ganttUpper.view.getVisibleDateIndexOffset(originStart, originEnd);

        const currentX = this.item().refs.x + this.barDragMoveDistance + this.dragScrollDistance;
        const currentDate = this.ganttUpper.view.getDateAtX(currentX);
        const currentStartX = this.ganttUpper.view.getXAtDate(currentDate);

        let start = currentDate;
        // 根据索引差值计算新的结束日期
        let end = this.ganttUpper.view.getDateByIndexOffset(currentDate, indexOffset);

        // 日视图特殊逻辑处理
        if (this.ganttUpper.view.viewType === GanttViewType.day) {
            const dayWidth = this.ganttUpper.view.getDayWidth(currentDate);
            if (currentX > currentStartX + dayWidth / 2) {
                start = this.ganttUpper.view.getDateByIndexOffset(start, 1);
                end = this.ganttUpper.view.getDateByIndexOffset(end, 1);
            }
        }

        if (this.dragScrolling) {
            const left = currentX - this.barDragMoveDistance;
            this.barElement.style.left = left + 'px';
        }

        this.openDragBackdrop(this.barElement, start, end);

        if (!this.isStartOrEndInsideView(start, end)) {
            return;
        }
        this.updateItemDate(start, end);
        this.dragContainer.dragMoved.emit({ item: this.item().origin });
    }

    private barBeforeHandleDragMove() {
        const { x, start, minRangeWidthWidth } = this.startOfBarHandle();
        const width = this.item().refs.width + this.barHandleDragMoveAndScrollDistance * -1;
        const diffs = this.ganttUpper.view.getVisibleDateIndexOffset(start, this.item().end);

        if (width > dragMinWidth && diffs > 0) {
            this.barElement.style.width = width + 'px';
            this.barElement.style.left = x + 'px';
            this.openDragBackdrop(this.barElement, start, this.item().end);

            if (!this.isStartOrEndInsideView(start, this.item().end)) {
                return;
            }

            this.updateItemDate(start, this.item().end);
        } else {
            if (this.barHandleDragMoveRecordDiffs > 0 && diffs <= 0) {
                this.barElement.style.width = minRangeWidthWidth + 'px';
                const x = this.ganttUpper.view.getXAtDate(this.item().end);
                this.barElement.style.left = x + 'px';
            }
            this.openDragBackdrop(this.barElement, this.item().end, this.item().end);
            this.updateItemDate(this.item().end, this.item().end);
        }
        this.barHandleDragMoveRecordDiffs = diffs;

        this.dragContainer.dragMoved.emit({ item: this.item().origin });
    }

    private barAfterHandleDragMove() {
        const { width, end } = this.endOfBarHandle();
        const offset = this.ganttUpper.view.getVisibleDateIndexOffset(this.item().start, end);

        if (width > dragMinWidth && offset > 0) {
            this.barElement.style.width = width + 'px';
            this.openDragBackdrop(this.barElement, this.item().start, end);
            if (!this.isStartOrEndInsideView(this.item().start, end)) {
                return;
            }
            this.updateItemDate(this.item().start, end);
        } else {
            if (this.barHandleDragMoveRecordDiffs > 0 && offset <= 0) {
                const minRangeWidth = this.ganttUpper.view.getPrecisionUnitWidth(this.item().start);
                this.barElement.style.width = minRangeWidth + 'px';
            }
            this.openDragBackdrop(this.barElement, this.item().start, this.item().start);
            this.updateItemDate(this.item().start, this.item().start);
        }
        this.barHandleDragMoveRecordDiffs = offset;
        this.dragContainer.dragMoved.emit({ item: this.item().origin });
    }

    private calcLinkLinePositions(target: HTMLElement, isBefore: boolean) {
        const rootRect = this.dom.root.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const layerRect = target.parentElement.parentElement.getBoundingClientRect();
        return {
            x1: layerRect.left + (isBefore ? 0 : layerRect.width) - rootRect.left,
            y1: layerRect.top + layerRect.height / 2 - rootRect.top,
            x2: targetRect.left - rootRect.left + targetRect.width / 2,
            y2: targetRect.top - rootRect.top + targetRect.height / 2
        };
    }

    private createLinkDraggingLine() {
        if (!this.linkDraggingLine) {
            const svgElement = createSvgElement('svg', 'gantt-link-drag-container');
            const linElement = createSvgElement('line', 'link-dragging-line');
            linElement.style.pointerEvents = 'none';
            svgElement.appendChild(linElement);
            this.dom.root.appendChild(svgElement);
            this.linkDraggingLine = linElement;
        }
    }

    private destroyLinkDraggingLine() {
        if (this.linkDraggingLine) {
            this.linkDraggingLine.parentElement.remove();
            this.linkDraggingLine = null;
        }
    }

    private cleanupLinkDrag(handle: HTMLElement, event: any, isBegin: boolean) {
        handle.style.pointerEvents = '';

        if (this.barDragRef) {
            this.barDragRef.disabled = false;
        }

        if (event?.source) {
            // 计算line拖动的落点位于目标Bar的值，如果值大于Bar宽度的一半，说明是拖动到Begin位置，否则则为拖动到End位置
            if (this.dragContainer.linkDragPath.to) {
                const placePointX =
                    event.source.getRootElement().getBoundingClientRect().x -
                    this.dragContainer.linkDragPath.to.element.getBoundingClientRect().x;

                this.dragContainer.emitLinkDragEnded({
                    ...this.dragContainer.linkDragPath.to,
                    pos: placePointX < this.dragContainer.linkDragPath.to.item.refs.width / 2 ? InBarPosition.start : InBarPosition.finish
                });
            } else {
                this.dragContainer.emitLinkDragEnded();
            }
            event.source.reset();
        } else {
            this.dragContainer.emitLinkDragEnded();
        }

        this.barElement.classList.remove(activeClass);
        this.destroyLinkDraggingLine();
    }

    private startScrollInterval = () => {
        if (this.scrollIntervalActive) {
            return;
        }
        this.scrollIntervalActive = true;
        interval(0, animationFrameScheduler)
            .pipe(
                takeUntil(this.stopScrollTimers$),
                finalize(() => {
                    this.scrollIntervalActive = false;
                })
            )
            .subscribe(() => {
                const node = this.dom.mainContainer;
                const scrollStep = this.autoScrollStep;
                if (this._horizontalScrollDirection === AutoScrollHorizontalDirection.LEFT) {
                    node.scrollBy(-scrollStep, 0);
                } else if (this._horizontalScrollDirection === AutoScrollHorizontalDirection.RIGHT) {
                    node.scrollBy(scrollStep, 0);
                }
            });
    };

    private startScrollingIfNecessary(pointerX: number, pointerY: number) {
        const clientRect = this.dom.mainContainer.getBoundingClientRect();
        const scrollLeft = this.dom.mainContainer.scrollLeft;
        if (isPointerNearClientRect(clientRect, DROP_PROXIMITY_THRESHOLD, pointerX, pointerY)) {
            const horizontalScrollDirection = getHorizontalScrollDirection(clientRect, pointerX);

            if (
                (horizontalScrollDirection === AutoScrollHorizontalDirection.LEFT && scrollLeft > 0) ||
                (horizontalScrollDirection === AutoScrollHorizontalDirection.RIGHT &&
                    scrollLeft < this.ganttUpper.view.width - clientRect.width)
            ) {
                this._horizontalScrollDirection = horizontalScrollDirection;
                this.autoScrollSpeedRates = getAutoScrollSpeedRates(clientRect, pointerX, horizontalScrollDirection);
                this.dragScrolling = true;
                this._ngZone.runOutsideAngular(this.startScrollInterval);
            } else {
                this.dragScrolling = false;
                this.stopScrolling();
            }
        }
    }

    // Conditions to stop auto-scroll: when the start is greater than the end and the bar appears in the view
    private isStartGreaterThanEndWhenBarHandleDragMove(isBefore: boolean) {
        let isStartGreaterThanEnd: boolean;
        let isBarAppearsInView: boolean;

        const scrollLeft = this.dom.mainContainer.scrollLeft;
        const clientWidth = this.dom.mainContainer.clientWidth;
        const xThreshold = clientWidth * DROP_PROXIMITY_THRESHOLD;

        if (isBefore) {
            const { start, minRangeWidthWidth } = this.startOfBarHandle();
            const xPointerByEndDate = this.ganttUpper.view.getXAtDate(this.item().end);

            isStartGreaterThanEnd = start.value > this.item().end.value;
            isBarAppearsInView = xPointerByEndDate + minRangeWidthWidth + xThreshold <= scrollLeft + clientWidth;
        } else {
            const { end } = this.endOfBarHandle();
            const xPointerByStartDate = this.ganttUpper.view.getXAtDate(this.item().start);

            isStartGreaterThanEnd = end.value < this.item().start.value;
            isBarAppearsInView = scrollLeft + xThreshold <= xPointerByStartDate;
        }

        return isStartGreaterThanEnd && isBarAppearsInView ? true : false;
    }

    // Some data information about dragging start until it is equal to or greater than end
    private startOfBarHandle() {
        const x = this.item().refs.x + this.barHandleDragMoveAndScrollDistance;
        return {
            x,
            start: this.ganttUpper.view.getDateAtX(x),
            minRangeWidthWidth: this.ganttUpper.view.getPrecisionUnitWidth(this.item().end)
        };
    }

    // Some data information about dragging end of bar handle
    private endOfBarHandle() {
        const width = this.item().refs.width + this.barHandleDragMoveAndScrollDistance;

        return {
            width,
            end: this.ganttUpper.view.getDateAtX(this.item().refs.x + width)
        };
    }

    private stopScrolling() {
        this.scrollIntervalActive = false;
        this.stopScrollTimers$.next();
    }

    private isStartOrEndInsideView(start: GanttDate, end: GanttDate) {
        const itemStart = start.getUnixTime();
        const itemEnd = end.getUnixTime();
        const viewStart = this.ganttUpper.view.start.getUnixTime();
        const viewEnd = this.ganttUpper.view.end.getUnixTime();
        if (itemStart < viewStart || itemEnd > viewEnd) {
            return false;
        } else {
            return true;
        }
    }

    private updateItemDate(start: GanttDate, end: GanttDate) {
        this.item().updateDate(this.ganttUpper.view.alignToPrecisionStart(start), this.ganttUpper.view.alignToPrecisionEnd(end));
    }

    initialize(elementRef: ElementRef, item: GanttItemInternal, ganttUpper: GanttUpper) {
        this.barElement = elementRef.nativeElement;
        this.ganttUpper = ganttUpper;
        this.item.set(item);
    }

    private createBarDragRef() {
        if (this.barDragRef) {
            this.barDragRef.disabled = this.dragDisabled;
        } else if (!this.dragDisabled) {
            this.barDragRef = this.createBarDrag();
        }
    }

    private createBarHandleDragRefs() {
        if (this.barHandleDragRefs.length > 0) {
            this.barHandleDragRefs.forEach((dragRef) => {
                dragRef.disabled = this.dragDisabled;
            });
        } else if (!this.dragDisabled) {
            this.barHandleDragRefs = this.createBarHandleDrags();
        }
    }

    private createLinkDragRefs() {
        if (this.linkDragRefs.length > 0) {
            this.linkDragRefs.forEach((dragRef) => {
                dragRef.disabled = this.linkDragDisabled;
            });
        } else if (!this.linkDragDisabled) {
            this.linkDragRefs = this.createLinkHandleDrags();
        }
    }

    createDrags() {
        this.createMouseEvents();
        this.createBarDragRef();
        this.createBarHandleDragRefs();
        this.createLinkDragRefs();
    }

    updateItem(item: GanttItemInternal) {
        this.item.set(item);
    }

    ngOnDestroy() {
        this.cancelActiveDrag(new MouseEvent('mouseup'));
        this.endDragSession();
        this.stopScrolling();
        this.dragScrolling = false;
        this.dragScrollDistance = 0;
        this.barDragMoveDistance = 0;
        this.clearDraggingStyles();
        this.closeDragBackdrop();
        this.barDragRef?.dispose();
        this.linkDragRefs?.forEach((dragRef) => dragRef.dispose());
        this.barHandleDragRefs?.forEach((dragRef) => dragRef.dispose());
        this.destroy$.next();
        this.destroy$.complete();
        this.stopScrollTimers$.complete();
    }
}
