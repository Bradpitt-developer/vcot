import React, { useEffect, useMemo, useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { ChevronLeft, ChevronRight, X } from "lucide-react-native";

import { colors, radii, shadow, spacing } from "../constants/theme";
import { dateKeyInTimeZone } from "../utils/report";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function parseDateKey(key: string): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1,
    day: Number(match[3]),
  };
}

function toDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function formatDisplayDate(key: string): string {
  const parsed = parseDateKey(key);
  if (!parsed) return key;
  return `${parsed.day} ${MONTHS[parsed.month].slice(0, 3)} ${parsed.year}`;
}

export function CalendarPicker({
  visible,
  value,
  onSelect,
  onClose,
}: {
  visible: boolean;
  value: string;
  onSelect: (date: string) => void;
  onClose: () => void;
}) {
  const today = dateKeyInTimeZone(new Date());
  const parsedValue = parseDateKey(value) ?? parseDateKey(today)!;
  const [cursor, setCursor] = useState({
    year: parsedValue.year,
    month: parsedValue.month,
  });
  const { height } = useWindowDimensions();

  useEffect(() => {
    if (!visible) return;
    const parsed = parseDateKey(value);
    if (parsed) setCursor({ year: parsed.year, month: parsed.month });
  }, [visible, value]);

  const cells = useMemo(() => {
    const firstWeekday = new Date(Date.UTC(cursor.year, cursor.month, 1)).getUTCDay();
    const daysInMonth = new Date(Date.UTC(cursor.year, cursor.month + 1, 0)).getUTCDate();
    const result: Array<{ key: string; day: number } | null> = [];
    for (let index = 0; index < firstWeekday; index += 1) result.push(null);
    for (let day = 1; day <= daysInMonth; day += 1) {
      result.push({ key: toDateKey(cursor.year, cursor.month, day), day });
    }
    return result;
  }, [cursor]);

  const shiftMonth = (delta: number) => {
    setCursor((current) => {
      const next = new Date(Date.UTC(current.year, current.month + delta, 1));
      return { year: next.getUTCFullYear(), month: next.getUTCMonth() };
    });
  };

  const canGoNext =
    cursor.year < Number(today.slice(0, 4)) ||
    (cursor.year === Number(today.slice(0, 4)) && cursor.month < Number(today.slice(5, 7)) - 1);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <Pressable style={styles.backdropPress} onPress={onClose} />
        <View style={[styles.sheet, { maxHeight: height * 0.85 }]}>
          <View style={styles.grabber} />
          <View style={styles.header}>
            <View>
              <Text style={styles.title}>Choose date</Text>
              <Text style={styles.subtitle}>Transport report date</Text>
            </View>
            <Pressable
              onPress={onClose}
              accessibilityLabel="Close calendar"
              hitSlop={8}
              style={styles.closeButton}
            >
              <X size={18} color={colors.muted} />
            </Pressable>
          </View>

          <View style={styles.monthRow}>
            <Pressable
              onPress={() => shiftMonth(-1)}
              accessibilityLabel="Previous month"
              hitSlop={8}
              style={styles.monthButton}
            >
              <ChevronLeft size={20} color={colors.primary} />
            </Pressable>
            <Text style={styles.monthTitle}>
              {MONTHS[cursor.month]} {cursor.year}
            </Text>
            <Pressable
              onPress={() => canGoNext && shiftMonth(1)}
              disabled={!canGoNext}
              accessibilityLabel="Next month"
              hitSlop={8}
              style={[styles.monthButton, !canGoNext && styles.monthButtonDisabled]}
            >
              <ChevronRight
                size={20}
                color={canGoNext ? colors.primary : colors.disabled}
              />
            </Pressable>
          </View>

          <View style={styles.weekRow}>
            {WEEKDAYS.map((day) => (
              <Text key={day} style={styles.weekday}>
                {day}
              </Text>
            ))}
          </View>

          <View style={styles.grid}>
            {cells.map((cell, index) => {
              if (!cell) return <View key={`blank-${index}`} style={styles.cell} />;
              const disabled = cell.key > today;
              const selected = cell.key === value;
              const isToday = cell.key === today;
              return (
                <Pressable
                  key={cell.key}
                  disabled={disabled}
                  onPress={() => {
                    onSelect(cell.key);
                    onClose();
                  }}
                  style={[
                    styles.cell,
                    selected && styles.cellSelected,
                    !selected && isToday && styles.cellToday,
                  ]}
                >
                  <Text
                    style={[
                      styles.dayText,
                      disabled && styles.dayDisabled,
                      selected && styles.daySelected,
                      !selected && isToday && styles.dayToday,
                    ]}
                  >
                    {cell.day}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <View style={styles.footer}>
            <Pressable
              onPress={() => {
                onSelect(today);
                onClose();
              }}
              style={styles.todayButton}
            >
              <Text style={styles.todayText}>Today</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: colors.overlay,
  },
  backdropPress: {
    flex: 1,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.xl,
    borderTopRightRadius: radii.xl,
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xxl,
    ...shadow.raised,
  },
  grabber: {
    alignSelf: "center",
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.line,
    marginBottom: spacing.md,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.lg,
  },
  title: {
    fontSize: 16,
    fontWeight: "800",
    color: colors.ink,
  },
  subtitle: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
  },
  closeButton: {
    width: 34,
    height: 34,
    borderRadius: radii.pill,
    backgroundColor: colors.canvas,
    alignItems: "center",
    justifyContent: "center",
  },
  monthRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: spacing.md,
  },
  monthButton: {
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: colors.primaryTint,
    alignItems: "center",
    justifyContent: "center",
  },
  monthButtonDisabled: {
    backgroundColor: colors.canvas,
  },
  monthTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.ink,
  },
  weekRow: {
    flexDirection: "row",
    marginBottom: spacing.sm,
  },
  weekday: {
    flex: 1,
    textAlign: "center",
    fontSize: 11,
    fontWeight: "700",
    color: colors.faint,
  },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
  },
  cell: {
    width: "14.2857%",
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  cellSelected: {
    backgroundColor: colors.primary,
    borderRadius: radii.pill,
  },
  cellToday: {
    borderWidth: 1,
    borderColor: colors.primary,
    borderRadius: radii.pill,
  },
  dayText: {
    fontSize: 14,
    fontWeight: "600",
    color: colors.ink,
  },
  dayDisabled: {
    color: colors.disabled,
  },
  daySelected: {
    color: colors.white,
    fontWeight: "800",
  },
  dayToday: {
    color: colors.primary,
    fontWeight: "800",
  },
  footer: {
    alignItems: "center",
    marginTop: spacing.md,
  },
  todayButton: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.pill,
    backgroundColor: colors.primarySoft,
  },
  todayText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.primaryDark,
  },
});
