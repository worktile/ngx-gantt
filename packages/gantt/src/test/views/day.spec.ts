import { GanttDate } from '../../utils/date';
import { GanttViewDay } from '../../views/day';
import { date, today } from './mock';
import { hasWeekFormatToken } from '../../views/view';

describe('GanttViewDay', () => {
    let ganttViewDay: GanttViewDay;

    beforeEach(() => {
        ganttViewDay = new GanttViewDay(date.start, date.end, {
            unitWidth: 20,
            start: today.startOfYear().startOfWeek(),
            end: today.endOfYear().endOfWeek()
        });
    });

    it(`should has correct view start`, () => {
        const startOfDay = ganttViewDay.rangeStartOf(date.start.date).getUnixTime();
        expect(startOfDay).toEqual(new GanttDate('2019-12-30 00:00:00').getUnixTime());
    });

    it(`should has correct view end`, () => {
        const endOfDay = ganttViewDay.rangeEndOf(date.end.date).getUnixTime();
        expect(endOfDay).toEqual(new GanttDate('2021-01-03 23:59:59').getUnixTime());
    });

    it(`should has correct cell width`, () => {
        const dayCellWidth = ganttViewDay.getDayWidth(date.start.date);
        expect(dayCellWidth).toEqual(20);
    });

    it(`should has correct primary width`, () => {
        const dayPeriodWidth = ganttViewDay.getPeriodWidth();
        expect(dayPeriodWidth).toEqual(140);
    });

    it(`should has correct period ticks`, () => {
        const dayTicks = ganttViewDay.getPeriodTicks();
        expect(dayTicks.length).toBe(54);
    });

    it(`should has correct unit ticks`, () => {
        const dayTicks = ganttViewDay.getUnitTicks();
        expect(dayTicks.length).toBe(371);
    });

    it(`should keep the current week number in period label for boundary weeks`, () => {
        const view = new GanttViewDay(
            { date: new GanttDate('2022-01-01 00:00:00'), isCustom: true },
            { date: new GanttDate('2022-02-28 23:59:59'), isCustom: true },
            {
                unitWidth: 20,
                tickFormats: {
                    period: `'semaine' I`,
                    unit: 'd'
                }
            }
        );

        const weekStart = new GanttDate('2022-01-31 12:00:00').startOfWeek();
        const boundaryTick = view.getPeriodTicks().find((tick) => tick.date.getTime() === weekStart.getTime());
        expect(boundaryTick).toBeDefined();
        expect(boundaryTick.label.text).toBe(`semaine ${weekStart.format('I')}`);
    });

    it(`should still use the next month in period label when format has no week token`, () => {
        const view = new GanttViewDay(
            { date: new GanttDate('2022-01-01 00:00:00'), isCustom: true },
            { date: new GanttDate('2022-02-28 23:59:59'), isCustom: true },
            {
                unitWidth: 20,
                tickFormats: {
                    period: `'week' MMMM yyyy`,
                    unit: 'd'
                }
            }
        );

        const weekStart = new GanttDate('2022-01-31 12:00:00').startOfWeek();
        const boundaryTick = view.getPeriodTicks().find((tick) => tick.date.getTime() === weekStart.getTime());
        expect(boundaryTick).toBeDefined();
        expect(boundaryTick.label.text).toBe('week February 2022');
    });

    it('should detect week format tokens outside quoted literals', () => {
        expect(hasWeekFormatToken(`'week' MMMM yyyy`)).toBeFalse();
        expect(hasWeekFormatToken(`'semaine' w`)).toBeTrue();
        expect(hasWeekFormatToken('yyyy-MM-dd')).toBeFalse();
        expect(hasWeekFormatToken(`yyyy 'W'`)).toBeFalse();
        expect(hasWeekFormatToken('RRRR-I')).toBeTrue();
    });
});
