import { Component, provideZonelessChangeDetection, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { GanttViewType } from '../../class/view-type';
import { NgxGanttComponent } from '../../gantt.component';
import { NgxGanttModule } from '../../gantt.module';
import { NgxGanttRootComponent } from '../../root.component';
import { getMockItems } from './mocks/data';

@Component({
    selector: 'test-gantt-zoneless',
    template: `
        <ngx-gantt [items]="items" [viewType]="viewType" [virtualScrollEnabled]="true">
            <ngx-gantt-table></ngx-gantt-table>
        </ngx-gantt>
    `,
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NgxGanttModule]
})
export class TestGanttZonelessComponent {
    readonly gantt = viewChild.required(NgxGanttComponent);

    items = getMockItems();

    viewType = GanttViewType.day;
}

describe('gantt-zoneless', () => {
    beforeEach(() => {
        TestBed.configureTestingModule({
            imports: [TestGanttZonelessComponent],
            providers: [provideZonelessChangeDetection()]
        });
    });

    it('should stabilize when vertical scrollbar width stays 0 with virtual scroll enabled', async () => {
        const fixture = TestBed.createComponent(TestGanttZonelessComponent);
        fixture.detectChanges();
        await fixture.whenStable();

        const gantt = fixture.componentInstance.gantt();
        const ganttRoot = fixture.debugElement.query(By.directive(NgxGanttRootComponent)).componentInstance as NgxGanttRootComponent;

        expect(gantt.virtualScrollEnabled()).toBeTrue();
        expect(gantt.virtualScroll().getRenderedRange().end).toBeGreaterThan(0);

        // Overlay scrollbars never report a scrollbar width. Measurements must not notify Angular
        // again unless the computed values actually changed, otherwise zoneless apps keep scheduling
        // render ticks and fail with NG0103 ("endless change notifications").
        spyOn(ganttRoot, 'computeScrollBarOffset').and.callFake(() => {
            ganttRoot.verticalScrollbarWidth = 0;
            ganttRoot.horizontalScrollbarHeight = 0;
        });
        ganttRoot.verticalScrollbarWidth = 0;
        ganttRoot.horizontalScrollbarHeight = 0;

        const markForCheckSpy = spyOn(gantt['cdr'], 'markForCheck').and.callThrough();

        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
        await fixture.whenStable();

        expect(markForCheckSpy).not.toHaveBeenCalled();
    });
});
