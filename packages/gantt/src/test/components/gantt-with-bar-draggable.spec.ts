import { CommonModule } from '@angular/common';
import { ApplicationRef, Component, DebugElement, provideZoneChangeDetection, ChangeDetectionStrategy } from '@angular/core';
import { ComponentFixture, DeferBlockState, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NgxGanttBarComponent } from 'ngx-gantt';
import { GanttDragEvent, GanttLinkDragEvent } from '../../class';
import { NgxGanttComponent } from '../../gantt.component';
import { NgxGanttModule } from '../../gantt.module';
import { NgxGanttRootComponent } from '../../root.component';
import { GanttDate } from '../../utils/date';
import { dispatchMouseEvent } from '../../utils/testing';

const activeClass = 'gantt-bar-active';

const mockBarItems = [
    {
        id: 'item-0101',
        title: 'VERSION 0101',
        start: new GanttDate('2020-03-31 22:34:35').getUnixTime(),
        end: new GanttDate('2020-06-05 08:53:20').getUnixTime(),
        color: '#FF0000'
    },
    {
        id: 'item-0203',
        title: 'VERSION 0203',
        start: new GanttDate('2020-04-23 20:07:55').getUnixTime(),
        end: new GanttDate('2020-06-23 00:00:00').getUnixTime(),
        links: ['item-0204']
    },
    {
        id: 'item-0204',
        title: 'VERSION 0204',
        start: new GanttDate('2020-06-02 02:21:15').getUnixTime(),
        end: new GanttDate('2020-06-18 02:26:40').getUnixTime(),
        links: ['item-0101']
    }
];

const mockResetBarItems = [
    { ...mockBarItems[0], draggable: false, linkable: false },
    { ...mockBarItems[1], linkable: false },
    { ...mockBarItems[2], draggable: false }
];

@Component({
    selector: 'test-gantt-bar',
    template: ` <ngx-gantt
        #gantt
        [items]="items"
        [viewType]="viewType"
        [draggable]="draggable"
        [linkable]="linkable"
        (dragEnded)="dragEnded($event)"
        (dragStarted)="dragStarted($event)"
        (linkDragEnded)="linkDragEnded($event)"
        (linkDragStarted)="linkDragStarted($event)"
    >
        <ngx-gantt-table>
            <ngx-gantt-column name="标题" width="200px">
                <ng-template #cell let-item="item">
                    {{ item.title }}
                </ng-template>
            </ngx-gantt-column>
        </ngx-gantt-table>
    </ngx-gantt>`,
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false
})
export class TestGanttBarComponent {
    constructor() {}

    viewType = 'month';

    items = [...mockBarItems];

    draggable = true;

    linkable = true;

    dragEnded(event: GanttDragEvent) {
        console.log(event);
    }

    dragStarted(event: GanttDragEvent) {
        console.log(event);
    }

    linkDragEnded(event: GanttLinkDragEvent) {
        console.log(event);
    }

    linkDragStarted(event: GanttLinkDragEvent) {
        console.log(event);
    }
}

function dragEvent(fixture: ComponentFixture<TestGanttBarComponent>, dragElement: HTMLElement, barElement?: HTMLElement) {
    const dragMaskElement = fixture.debugElement.query(By.css('.gantt-drag-mask')).nativeElement;
    const dragBackdropElement = fixture.debugElement.query(By.css('.gantt-drag-backdrop')).nativeElement;
    const dragStartSpy = spyOn(fixture.componentInstance, 'dragStarted');
    const dragEndSpy = spyOn(fixture.componentInstance, 'dragEnded');
    barElement = barElement || dragElement;

    dispatchMouseEvent(dragElement, 'mousedown');
    fixture.detectChanges();

    dispatchMouseEvent(document, 'mousemove', 50);
    fixture.detectChanges();
    expect(dragStartSpy).toHaveBeenCalledTimes(1);
    expect(barElement.style.getPropertyValue('pointer-events')).toEqual('none');
    expect(barElement.classList).toContain('gantt-bar-draggable-drag');

    dispatchMouseEvent(document, 'mousemove', 200);
    fixture.detectChanges();
    expect(dragMaskElement.style.getPropertyValue('display')).toEqual('block');
    expect(dragBackdropElement.style.getPropertyValue('display')).toEqual('block');

    dispatchMouseEvent(document, 'mouseup', 200);
    tick(100);
    fixture.detectChanges();
    expect(barElement.style.getPropertyValue('pointer-events')).toEqual('');
    expect(barElement.classList).not.toContain('gantt-bar-draggable-drag');
    expect(dragMaskElement.style.getPropertyValue('display')).toEqual('none');
    expect(dragBackdropElement.style.getPropertyValue('display')).toEqual('none');
    expect(dragEndSpy).toHaveBeenCalledTimes(1);
}

function linkDragEvent(fixture: ComponentFixture<TestGanttBarComponent>, dragElement: HTMLElement) {
    const root = fixture.debugElement.query(By.directive(NgxGanttRootComponent));

    dispatchMouseEvent(dragElement, 'mousedown');
    fixture.detectChanges();

    dispatchMouseEvent(document, 'mousemove', 10, 10);
    fixture.detectChanges();

    const ganttLinkDragContainer = root.nativeElement.querySelector('.gantt-link-drag-container');
    const linkDraggingLine = root.nativeElement.querySelector('.link-dragging-line');
    expect(ganttLinkDragContainer).toBeTruthy();
    expect(linkDraggingLine).toBeTruthy();

    dispatchMouseEvent(document, 'mousemove', 200, -30);
    fixture.detectChanges();

    dispatchMouseEvent(document, 'mouseup', 200, -30);
    fixture.detectChanges();
}

describe('bar-drag', () => {
    let fixture: ComponentFixture<TestGanttBarComponent>;
    let ganttComponentInstance: TestGanttBarComponent;
    let ganttDebugElement: DebugElement;

    beforeEach(async () => {
        TestBed.configureTestingModule({
            imports: [CommonModule, NgxGanttModule],
            declarations: [TestGanttBarComponent],
            providers: [provideZoneChangeDetection()]
        }).compileComponents();
        fixture = TestBed.createComponent(TestGanttBarComponent);
        fixture.detectChanges();
        await fixture.whenStable();
        ganttDebugElement = fixture.debugElement.query(By.directive(NgxGanttComponent));
        ganttComponentInstance = fixture.componentInstance;
        await fixture.whenStable();
        fixture.detectChanges();
        const blocks = await fixture.getDeferBlocks();
        for (const block of blocks) {
            await block.render(DeferBlockState.Complete);
        }
    });

    it('should active when mouse enter bar', () => {
        fixture.detectChanges();
        const barElement = fixture.debugElement.query(By.directive(NgxGanttBarComponent)).nativeElement;
        dispatchMouseEvent(barElement, 'mouseenter');
        expect(barElement.classList).toContain(activeClass);
        dispatchMouseEvent(barElement, 'mouseleave');
        expect(barElement.classList).not.toContain(activeClass);
    });

    it('should has correct style when reset draggable or linkable to false of item', async () => {
        ganttComponentInstance.items = [...mockResetBarItems];
        fixture.detectChanges();
        const barElements = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent));
        dispatchMouseEvent(barElements[0].nativeElement, 'mouseenter');
        expect(barElements[0].nativeElement.classList).not.toContain(activeClass);
        dispatchMouseEvent(barElements[1].nativeElement, 'mouseenter');
        expect(barElements[1].nativeElement.classList).toContain(activeClass);
        dispatchMouseEvent(barElements[2].nativeElement, 'mouseenter');
        expect(barElements[2].nativeElement.classList).toContain(activeClass);

        ganttComponentInstance.items = [...mockBarItems];
        fixture.detectChanges();
        dispatchMouseEvent(barElements[2].nativeElement, 'mouseenter');
        expect(barElements[2].nativeElement.classList).toContain(activeClass);
    });

    it('should bar drag', fakeAsync(() => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[0];
        dragEvent(fixture, bar.nativeElement);
        tick(200);
        expect(bar.componentInstance.item().start.getUnixTime()).toEqual(new GanttDate('2020-04-21 00:00:00').getUnixTime());
        // TODO：拖拽时根据 X 坐标计算 end 时间，精度获取不一致需要修改测试
        // expect(bar.componentInstance.item().end.getUnixTime()).toEqual(new GanttDate('2020-06-26 23:59:59').getUnixTime());
    }));

    it('should reset dragRef.disable when reset items', async () => {
        ganttComponentInstance.items = [...mockResetBarItems];
        fixture.detectChanges();
        let bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[0];
        bar.componentInstance.drag.barHandleDragRefs.forEach((dragRef) => {
            expect(dragRef.disabled).toEqual(true);
        });
        bar.componentInstance.drag.linkDragRefs.forEach((dragRef) => {
            expect(dragRef.disabled).toEqual(true);
        });

        ganttComponentInstance.items = [...mockBarItems];
        fixture.detectChanges();
        expect(bar.componentInstance.drag.barDragRef.disabled).toEqual(false);
        bar.componentInstance.drag.barHandleDragRefs.forEach((dragRef) => {
            expect(dragRef.disabled).toEqual(false);
        });
        bar.componentInstance.drag.linkDragRefs.forEach((dragRef) => {
            expect(dragRef.disabled).toEqual(false);
        });
    });

    it('should first bar handle drag', fakeAsync(() => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[1];
        const firstHandleElement = bar.queryAll(By.css('.drag-handles .handle'))[0].nativeElement;
        dragEvent(fixture, firstHandleElement, bar.nativeElement);
        tick(200);
        expect(bar.componentInstance.item().start.getUnixTime()).toEqual(new GanttDate('2020-05-14 00:00:00').getUnixTime());
    }));

    it('should last bar handles drag', fakeAsync(() => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[1];
        const lastHandleElement = bar.queryAll(By.css('.drag-handles .handle'))[1].nativeElement;
        dragEvent(fixture, lastHandleElement, bar.nativeElement);
        tick(200);
        expect(bar.componentInstance.item().end.getUnixTime()).toEqual(new GanttDate('2020-07-15 23:59:59').getUnixTime());
    }));

    it('should first bar link handle drag', () => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[2];
        const firstHandleElement = bar.queryAll(By.css('.link-handles .handle'))[0].nativeElement;
        linkDragEvent(fixture, firstHandleElement);
    });

    it('should last bar link handles drag', () => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[2];
        const lastHandleElement = bar.queryAll(By.css('.link-handles .handle'))[1].nativeElement;
        linkDragEvent(fixture, lastHandleElement);
    });

    it('should not resubscribe the auto-scroll interval while one is already active', () => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[0];
        const drag = bar.componentInstance.drag;
        const stopSpy = spyOn(drag['stopScrollTimers$'], 'next').and.callThrough();

        drag['startScrollInterval']();
        expect(drag['scrollIntervalActive']).toBeTrue();

        drag['startScrollInterval']();
        expect(stopSpy).not.toHaveBeenCalled();
        expect(drag['scrollIntervalActive']).toBeTrue();

        drag['stopScrolling']();
        expect(stopSpy).toHaveBeenCalledTimes(1);
        expect(drag['scrollIntervalActive']).toBeFalse();
    });

    it('should stop scrolling and end the active drag on pointercancel', () => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[0];
        const drag = bar.componentInstance.drag;
        const ganttComponent = ganttDebugElement.componentInstance as NgxGanttComponent;
        const dragEndedSpy = spyOn(fixture.componentInstance, 'dragEnded');

        dispatchMouseEvent(bar.nativeElement, 'mousedown');
        dispatchMouseEvent(document, 'mousemove', 50);
        fixture.detectChanges();
        expect(drag.barDragRef.isDragging()).toBeTrue();
        expect(ganttComponent.isDragging()).toBeTrue();

        drag['dragScrolling'] = true;
        drag['startScrollInterval']();
        expect(drag['scrollIntervalActive']).toBeTrue();

        bar.nativeElement.dispatchEvent(new MouseEvent('pointercancel', { bubbles: true, clientX: 50, clientY: 50 }));
        fixture.detectChanges();

        expect(drag.barDragRef.isDragging()).toBeFalse();
        expect(drag['scrollIntervalActive']).toBeFalse();
        expect(drag['dragScrolling']).toBeFalse();
        expect(ganttComponent.isDragging()).toBeFalse();
        expect(dragEndedSpy).toHaveBeenCalledTimes(1);
        expect(bar.nativeElement.classList).not.toContain('gantt-bar-draggable-drag');
    });

    it('should stop scrolling and end the active drag on touchcancel', () => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[0];
        const drag = bar.componentInstance.drag;
        const ganttComponent = ganttDebugElement.componentInstance as NgxGanttComponent;
        const dragEndedSpy = spyOn(fixture.componentInstance, 'dragEnded');

        dispatchMouseEvent(bar.nativeElement, 'mousedown');
        dispatchMouseEvent(document, 'mousemove', 50);
        fixture.detectChanges();
        expect(drag.barDragRef.isDragging()).toBeTrue();

        drag['dragScrolling'] = true;
        drag['startScrollInterval']();
        const touchCancelEvent = new Event('touchcancel', { bubbles: true });
        Object.defineProperty(touchCancelEvent, 'touches', { value: [] });
        Object.defineProperty(touchCancelEvent, 'changedTouches', { value: [{ pageX: 50, pageY: 50 }] });
        bar.nativeElement.dispatchEvent(touchCancelEvent);
        fixture.detectChanges();

        expect(drag.barDragRef.isDragging()).toBeFalse();
        expect(drag['scrollIntervalActive']).toBeFalse();
        expect(drag['dragScrolling']).toBeFalse();
        expect(ganttComponent.isDragging()).toBeFalse();
        expect(dragEndedSpy).toHaveBeenCalledTimes(1);
    });

    it('should end the active drag when the window loses focus', () => {
        fixture.detectChanges();
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[0];
        const drag = bar.componentInstance.drag;
        const dragEndedSpy = spyOn(fixture.componentInstance, 'dragEnded');

        dispatchMouseEvent(bar.nativeElement, 'mousedown');
        dispatchMouseEvent(document, 'mousemove', 50);
        fixture.detectChanges();
        expect(drag.barDragRef.isDragging()).toBeTrue();

        window.dispatchEvent(new Event('blur'));
        fixture.detectChanges();

        expect(drag.barDragRef.isDragging()).toBeFalse();
        expect(dragEndedSpy).toHaveBeenCalledTimes(1);
    });

    it('should not run change detection when the `mousedown` is dispatched on the handle', () => {
        const appRef = TestBed.inject(ApplicationRef);
        spyOn(appRef, 'tick');
        const bar = fixture.debugElement.queryAll(By.directive(NgxGanttBarComponent))[0];
        const firstHandleElement = bar.queryAll(By.css('.drag-handles .handle'))[0].nativeElement;
        const event = new Event('mousedown');
        spyOn(event, 'stopPropagation').and.callThrough();
        firstHandleElement.dispatchEvent(event);
        expect(appRef.tick).not.toHaveBeenCalled();
        expect(event.stopPropagation).toHaveBeenCalled();
    });
});
