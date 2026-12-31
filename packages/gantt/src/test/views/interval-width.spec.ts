import { differenceInDays } from 'date-fns';
import { GanttDate } from '../../utils/date';
import { GanttViewDay } from '../../views/day';
import { GanttViewMonth } from '../../views/month';
import { GanttViewQuarter } from '../../views/quarter';
import { GanttViewWeek } from '../../views/week';
import { GanttViewYear } from '../../views/year';
import { GanttView, GanttViewDate, GanttViewOptions } from '../../views/view';

function legacyCalculateIntervalWidth(view: GanttView, start: GanttDate, end: GanttDate): number {
    let result = 0;
    const days = differenceInDays(end.value, start.value);
    for (let i = 0; i < Math.abs(days); i++) {
        result += view.getDayWidth(start.addDays(i));
    }
    result = days >= 0 ? result : -result;
    return Number(result.toFixed(3));
}

const viewStart: GanttViewDate = { date: new GanttDate('2020-01-01 00:00:00'), isCustom: true };
const viewEnd: GanttViewDate = { date: new GanttDate('2024-12-31 23:59:59'), isCustom: true };

function createViews(): { name: string; view: GanttView }[] {
    const holidayOptions: GanttViewOptions['holiday'] = {
        isHoliday: (date) => date.getDay() === 0,
        hideHoliday: true
    };
    return [
        {
            name: 'day',
            view: new GanttViewDay(viewStart, viewEnd, { unitWidth: 35, holiday: holidayOptions })
        },
        {
            name: 'week',
            view: new GanttViewWeek(viewStart, viewEnd, { unitWidth: 280 })
        },
        {
            name: 'month',
            view: new GanttViewMonth(viewStart, viewEnd, { unitWidth: 280 })
        },
        {
            name: 'quarter',
            view: new GanttViewQuarter(viewStart, viewEnd, { unitWidth: 500 })
        },
        {
            name: 'year',
            view: new GanttViewYear(viewStart, viewEnd, { unitWidth: 480 })
        }
    ];
}

describe('GanttView interval width', () => {
    createViews().forEach(({ name, view }) => {
        it(`should match the day-by-day calculation in ${name} view`, () => {
            const intervalCases: [GanttDate, GanttDate][] = [
                [view.start.addDays(-10), view.start.addDays(50)],
                [view.start.addDays(12), view.start.addDays(12 + 365)],
                [view.start.addDays(13), view.start.addDays(13 + 1234)],
                [view.start.addDays(100), view.start.addDays(100)],
                [view.start.addDays(100), view.start.addDays(90)],
                [view.start.addDays(-30), view.start.addDays(-5)],
                [view.end.addDays(-15), view.end.addDays(10)]
            ];

            intervalCases.forEach(([start, end]) => {
                expect(view.calculateIntervalWidth(start, end))
                    .withContext(`${name}: ${start.format('yyyy-MM-dd')} -> ${end.format('yyyy-MM-dd')}`)
                    .toBe(legacyCalculateIntervalWidth(view, start, end));
            });

            const sampleDates = [
                view.start.addDays(-20),
                view.start,
                view.start.addDays(1),
                view.start.addDays(150),
                view.start.addDays(1500),
                view.end.addDays(-3),
                view.end.addDays(20)
            ];
            sampleDates.forEach((date) => {
                expect(view.getXAtDate(date))
                    .withContext(`${name}: getXAtDate(${date.format('yyyy-MM-dd')})`)
                    .toBe(legacyCalculateIntervalWidth(view, view.start, date));
            });

            const rangeStart = view.start.addDays(45);
            const rangeEnd = view.start.addDays(400);
            expect(view.calculateRangeWidth(rangeStart, rangeEnd)).toBe(
                legacyCalculateIntervalWidth(view, view.alignToPrecisionStart(rangeStart), view.alignToPrecisionEnd(rangeEnd).addSeconds(1))
            );
        });
    });

    it('should not call getDayWidth per query after the day prefix cache is built', () => {
        const monthView = new GanttViewMonth(
            { date: new GanttDate('2014-01-01 00:00:00'), isCustom: true },
            { date: new GanttDate('2027-12-31 23:59:59'), isCustom: true },
            { unitWidth: 280 }
        );
        const getDayWidthSpy = spyOn(monthView, 'getDayWidth').and.callThrough();
        const queryDate = new GanttDate('2026-01-01 00:00:00');

        monthView.getXAtDate(queryDate);
        expect(getDayWidthSpy.calls.count()).toBeGreaterThan(0);

        getDayWidthSpy.calls.reset();
        for (let i = 0; i < 50; i++) {
            monthView.getXAtDate(queryDate.addDays(i * 7));
        }
        expect(getDayWidthSpy.calls.count()).toBe(0);
    });
});
