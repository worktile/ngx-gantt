import { GanttDate } from '../../utils/date';
import { GanttViewWeek } from '../../views/week';
import { date, today } from './mock';

describe('GanttViewWeek', () => {
    let ganttViewWeek: GanttViewWeek;

    beforeEach(() => {
        ganttViewWeek = new GanttViewWeek(date.start, date.end, {
            unitWidth: 140,
            start: today.startOfYear().startOfWeek(),
            end: today.endOfYear().endOfWeek()
        });
    });

    it(`should has correct view start`, () => {
        const startOfWeek = ganttViewWeek.rangeStartOf(date.start.date).getUnixTime();
        expect(startOfWeek).toEqual(new GanttDate('2019-12-30 00:00:00').getUnixTime());
    });

    it(`should has correct view end`, () => {
        const endOfWeek = ganttViewWeek.rangeEndOf(date.end.date).getUnixTime();
        expect(endOfWeek).toEqual(new GanttDate('2021-01-03 23:59:59').getUnixTime());
    });

    it(`should has correct cell width`, () => {
        const weekCellWidth = ganttViewWeek.getDayWidth();
        expect(weekCellWidth).toEqual(20);
    });

    it(`should has correct primary width`, () => {
        const weekPeriodWidth = ganttViewWeek.getPeriodWidth();
        expect(weekPeriodWidth).toEqual(140);
    });

    it(`should has correct period ticks`, () => {
        const weekTicks = ganttViewWeek.getPeriodTicks();
        expect(weekTicks.length).toBe(54);
    });

    it(`should has correct unit ticks`, () => {
        const weekTicks = ganttViewWeek.getUnitTicks();
        expect(weekTicks.length).toBe(54);
    });

    it(`should keep the current week number in period label for boundary weeks`, () => {
        const view = new GanttViewWeek(
            { date: new GanttDate('2022-01-01 00:00:00'), isCustom: true },
            { date: new GanttDate('2022-02-28 23:59:59'), isCustom: true },
            {
                unitWidth: 140,
                tickFormats: {
                    period: `'semaine' I`,
                    unit: 'wo'
                }
            }
        );

        const weekStart = new GanttDate('2022-01-31 12:00:00').startOfWeek();
        const boundaryTick = view.getPeriodTicks().find((tick) => tick.date.getTime() === weekStart.getTime());
        expect(boundaryTick).toBeDefined();
        expect(boundaryTick.label.text).toBe(`semaine ${weekStart.format('I')}`);
    });
});
