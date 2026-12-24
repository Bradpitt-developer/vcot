import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect } from "@react-navigation/native";
import {
  CalendarDays,
  CheckCircle2,
  Clock3,
  Plus,
  Save,
  Trash2,
  Truck,
  X,
} from "lucide-react-native";

import { CalendarPicker, formatDisplayDate } from "../../components/CalendarPicker";
import { PrimaryButton } from "../../components/Buttons";
import { EmptyState } from "../../components/EmptyState";
import { ErrorBanner, FieldLabel, TextField } from "../../components/Form";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { SelectField, type SelectOption } from "../../components/SelectSheet";
import { colors, radii, shadow, spacing } from "../../constants/theme";
import { useToast } from "../../context/ToastContext";
import { data } from "../../services/data";
import type {
  TransportName,
  TransportReportRow,
  TransportSheet,
} from "../../types";
import { errorMessage } from "../../utils/format";
import { dateKeyInTimeZone } from "../../utils/report";

type DraftEntry = { lrNo: string; nagNo: string };
type ReportData = {
  date: string;
  claimed: TransportReportRow[];
  unclaimed: TransportReportRow[];
};

export function ManagerTransportScreen() {
  const { showToast } = useToast();
  const today = dateKeyInTimeZone(new Date());

  const [mode, setMode] = useState<"sheets" | "report">("sheets");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [names, setNames] = useState<TransportName[]>([]);
  const [sheets, setSheets] = useState<TransportSheet[]>([]);
  const [selectedNameId, setSelectedNameId] = useState<string | null>(null);
  const [draftEntries, setDraftEntries] = useState<DraftEntry[]>([{ lrNo: "", nagNo: "" }]);
  const [baleDrafts, setBaleDrafts] = useState<Record<string, string[]>>({});
  const [addingToSheet, setAddingToSheet] = useState<string | null>(null);
  const [sheetDrafts, setSheetDrafts] = useState<Record<string, DraftEntry[]>>({});

  const [reportDate, setReportDate] = useState(today);
  const [calendarVisible, setCalendarVisible] = useState(false);
  const [report, setReport] = useState<ReportData | null>(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);

  const loadSheets = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [namesResult, sheetsResult] = await Promise.all([
        data.transportNames(),
        data.transportSheets(),
      ]);
      setNames(namesResult);
      setSheets(sheetsResult);
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const loadReport = useCallback(async (date: string) => {
    setReportLoading(true);
    try {
      const result = await data.transportReport(date);
      setReport(result);
      setReportError(null);
    } catch (error) {
      setReportError(errorMessage(error));
    } finally {
      setReportLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadSheets();
    }, [loadSheets])
  );

  useEffect(() => {
    if (mode === "report") void loadReport(reportDate);
  }, [mode, reportDate, loadReport]);

  const nameOptions: SelectOption[] = useMemo(
    () => names.map((name) => ({ value: name.id, label: name.name })),
    [names]
  );

  const enabled = names.length > 0;
  const nextSerial = useMemo(
    () => sheets.reduce((max, sheet) => Math.max(max, sheet.serialId), 0) + 1,
    [sheets]
  );

  const validateDraftEntries = (entries: DraftEntry[], knownSheets: TransportSheet[]) => {
    const used = new Set(
      knownSheets.flatMap((sheet) => sheet.entries.map((entry) => entry.lrNo))
    );
    const seen = new Set<string>();
    const parsed: { lrNo: string; nagNo: number }[] = [];
    for (const draft of entries) {
      const lrNo = draft.lrNo.trim();
      if (!/^\d{15}$/.test(lrNo)) {
        throw new Error("LR No. must be exactly 15 digits.");
      }
      if (seen.has(lrNo) || used.has(lrNo)) {
        throw new Error(`LR No. ${lrNo} is already used on a sheet.`);
      }
      seen.add(lrNo);
      const nagNo = Number(draft.nagNo);
      if (!Number.isInteger(nagNo) || nagNo < 1 || nagNo > 100) {
        throw new Error("NAG No. must be a whole number from 1 to 100.");
      }
      parsed.push({ lrNo, nagNo });
    }
    return parsed;
  };

  const handleCreateSheet = async () => {
    setSaveError(null);
    if (!selectedNameId) {
      setSaveError("Select a transport name.");
      return;
    }
    try {
      const entries = validateDraftEntries(draftEntries, sheets);
      setSaving(true);
      const created = await data.createTransportSheet({
        transportNameId: selectedNameId,
        entries,
      });
      setDraftEntries([{ lrNo: "", nagNo: "" }]);
      await loadSheets(true);
      showToast(`Sheet #${created.serialId} saved.`, "success");
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const baleValuesFor = (sheet: TransportSheet, entryId: string, nagNo: number): string[] => {
    const saved = baleDrafts[entryId];
    if (saved) return saved;
    const entry = sheet.entries.find((candidate) => candidate.id === entryId);
    return entry ? [...entry.baleNos] : Array(nagNo).fill("");
  };

  const setBaleValue = (entryId: string, nagNo: number, index: number, value: string) => {
    const cleaned = value.replace(/\D/g, "").slice(0, 4);
    setBaleDrafts((current) => {
      const list = current[entryId] ?? Array(nagNo).fill("");
      const next = [...list];
      next[index] = cleaned;
      return { ...current, [entryId]: next };
    });
  };

  const handleSaveBales = async (sheet: TransportSheet) => {
    setSaveError(null);
    const baleNos: Record<string, string[]> = {};
    try {
      for (const entry of sheet.entries) {
        const values = baleValuesFor(sheet, entry.id, entry.nagNo);
        if (values.length !== entry.nagNo) {
          throw new Error(`Provide exactly ${entry.nagNo} bale box(es) for LR No. ${entry.lrNo}.`);
        }
        for (const value of values) {
          if (value !== "" && !/^\d{4}$/.test(value)) {
            throw new Error(`Each filled Bale No. for LR No. ${entry.lrNo} must be exactly 4 digits.`);
          }
        }
        const filled = values.filter(Boolean);
        if (new Set(filled).size !== filled.length) {
          throw new Error("Bale Nos. must be unique within the sheet.");
        }
        baleNos[entry.id] = values;
      }
      setSaving(true);
      await data.updateTransportSheet(sheet.id, { baleNos });
      setBaleDrafts((current) => {
        const next = { ...current };
        for (const entry of sheet.entries) delete next[entry.id];
        return next;
      });
      await loadSheets(true);
      showToast(`Sheet #${sheet.serialId} bale details saved.`, "success");
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleAddEntries = async (sheet: TransportSheet) => {
    setSaveError(null);
    const drafts = sheetDrafts[sheet.id] ?? [];
    try {
      const addEntries = validateDraftEntries(drafts, sheets);
      setSaving(true);
      await data.updateTransportSheet(sheet.id, { addEntries });
      setSheetDrafts((current) => ({ ...current, [sheet.id]: [] }));
      setAddingToSheet(null);
      await loadSheets(true);
      showToast(`Entries added to sheet #${sheet.serialId}.`, "success");
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScreenHeader title="Transport" subtitle="Sheets, bale details and daily report" />
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            colors={[colors.primary]}
            tintColor={colors.primary}
            onRefresh={() => {
              setRefreshing(true);
              void loadSheets(true);
            }}
          />
        }
      >
        <View style={styles.segment}>
          {(["sheets", "report"] as const).map((option) => (
            <Pressable
              key={option}
              onPress={() => setMode(option)}
              accessibilityRole="button"
              accessibilityState={{ selected: mode === option }}
              style={[styles.segmentButton, mode === option && styles.segmentActive]}
            >
              <Text style={[styles.segmentText, mode === option && styles.segmentTextActive]}>
                {option === "sheets" ? "Sheets" : "Transport report"}
              </Text>
            </Pressable>
          ))}
        </View>

        {loadError ? (
          <View>
            <ErrorBanner message={loadError} />
            <PrimaryButton
              label="Try again"
              variant="outline"
              compact
              onPress={() => void loadSheets()}
            />
          </View>
        ) : loading ? (
          <ActivityIndicator color={colors.primary} style={styles.spinner} />
        ) : mode === "sheets" ? (
          <>
            {!enabled ? (
              <EmptyState
                title="Transport not enabled"
                message="Ask your admin to assign the Transport work step to your account."
              />
            ) : (
              <>
                <SectionHeader title="New transport sheet" />
                <View style={styles.card}>
                  <View style={styles.metaRow}>
                    <View style={styles.metaItem}>
                      <FieldLabel label="Serial ID" hint="Automatic" />
                      <View style={styles.readOnlyPill}>
                        <Text style={styles.readOnlyText}>Sheet #{nextSerial}</Text>
                      </View>
                    </View>
                    <View style={styles.metaItem}>
                      <FieldLabel label="Date" hint="Automatic" />
                      <View style={styles.readOnlyPill}>
                        <Text style={styles.readOnlyText}>{formatDisplayDate(today)}</Text>
                      </View>
                    </View>
                  </View>

                  <SelectField
                    label="Transport name"
                    placeholder="Choose transport name"
                    value={selectedNameId}
                    options={nameOptions}
                    onChange={setSelectedNameId}
                    emptyText="No active transport names. Ask your admin to add one."
                  />

                  <View style={styles.divider} />
                  <FieldLabel label="Entries" hint="SL No. is automatic" />

                  {draftEntries.map((draft, index) => (
                    <View key={`draft-${index}`} style={styles.draftCard}>
                      <View style={styles.draftHeader}>
                        <View style={styles.slBadge}>
                          <Text style={styles.slText}>SL {index + 1}</Text>
                        </View>
                        {draftEntries.length > 1 ? (
                          <Pressable
                            onPress={() =>
                              setDraftEntries((current) =>
                                current.filter((_, position) => position !== index)
                              )
                            }
                            accessibilityLabel={`Remove entry ${index + 1}`}
                            hitSlop={8}
                          >
                            <Trash2 size={16} color={colors.danger} />
                          </Pressable>
                        ) : null}
                      </View>
                      <TextField
                        label="LR No. (15 digits)"
                        placeholder="Enter 15-digit LR number"
                        keyboardType="number-pad"
                        maxLength={15}
                        value={draft.lrNo}
                        onChangeText={(value) =>
                          setDraftEntries((current) =>
                            current.map((item, position) =>
                              position === index
                                ? { ...item, lrNo: value.replace(/\D/g, "").slice(0, 15) }
                                : item
                            )
                          )
                        }
                      />
                      <TextField
                        label="NAG No. (packages)"
                        placeholder="1 to 100"
                        keyboardType="number-pad"
                        maxLength={3}
                        value={draft.nagNo}
                        onChangeText={(value) =>
                          setDraftEntries((current) =>
                            current.map((item, position) =>
                              position === index
                                ? { ...item, nagNo: value.replace(/\D/g, "").slice(0, 3) }
                                : item
                            )
                          )
                        }
                      />
                    </View>
                  ))}

                  <PrimaryButton
                    label="Add another entry"
                    variant="soft"
                    compact
                    icon={<Plus size={16} color={colors.primaryDark} />}
                    onPress={() =>
                      setDraftEntries((current) => [...current, { lrNo: "", nagNo: "" }])
                    }
                  />

                  <ErrorBanner message={saveError} />
                  <PrimaryButton
                    label="Save transport sheet"
                    icon={<Save size={17} color={colors.white} />}
                    loading={saving}
                    onPress={() => void handleCreateSheet()}
                  />
                  <Text style={styles.hint}>
                    You can leave bale boxes empty and fill them later on the saved sheet.
                  </Text>
                </View>

                <SectionHeader title="Saved sheets" actionLabel={`${sheets.length} sheet(s)`} />
                {sheets.length === 0 ? (
                  <EmptyState
                    title="No sheets yet"
                    message="Save a sheet above to start recording LR and bale numbers."
                  />
                ) : (
                  sheets.map((sheet) => (
                    <View key={sheet.id} style={styles.card}>
                      <View style={styles.sheetHeader}>
                        <View style={styles.sheetIcon}>
                          <Truck size={18} color={colors.primaryDark} />
                        </View>
                        <View style={styles.sheetHeaderText}>
                          <Text style={styles.sheetTitle}>Sheet #{sheet.serialId}</Text>
                          <Text style={styles.sheetMeta}>
                            {formatDisplayDate(sheet.sheetDate)} · {sheet.transportName}
                          </Text>
                        </View>
                      </View>

                      {sheet.entries.map((entry) => {
                        const values = baleValuesFor(sheet, entry.id, entry.nagNo);
                        return (
                          <View key={entry.id} style={styles.entryCard}>
                            <View style={styles.entryTop}>
                              <Text style={styles.slText}>SL {entry.slNo}</Text>
                              <Text style={styles.lrText}>{entry.lrNo}</Text>
                              <View
                                style={[
                                  styles.statusPill,
                                  entry.status === "Claimed"
                                    ? styles.statusClaimed
                                    : styles.statusUnclaimed,
                                ]}
                              >
                                {entry.status === "Claimed" ? (
                                  <CheckCircle2
                                    size={12}
                                    color={colors.success}
                                    strokeWidth={2.4}
                                  />
                                ) : (
                                  <Clock3
                                    size={12}
                                    color={colors.warning}
                                    strokeWidth={2.4}
                                  />
                                )}
                                <Text
                                  style={[
                                    styles.statusText,
                                    entry.status === "Claimed"
                                      ? styles.statusTextClaimed
                                      : styles.statusTextUnclaimed,
                                  ]}
                                >
                                  {entry.status}
                                </Text>
                              </View>
                            </View>
                            <Text style={styles.entryMeta}>
                              NAG {entry.nagNo} · Bale count {entry.baleCount}/{entry.nagNo}
                            </Text>
                            <View style={styles.baleGrid}>
                              {values.map((value, index) => (
                                <View key={`${entry.id}-bale-${index}`} style={styles.baleBox}>
                                  <Text style={styles.baleIndex}>{index + 1}</Text>
                                  <TextInput
                                    value={value}
                                    onChangeText={(text) =>
                                      setBaleValue(entry.id, entry.nagNo, index, text)
                                    }
                                    placeholder="0000"
                                    placeholderTextColor={colors.faint}
                                    keyboardType="number-pad"
                                    maxLength={4}
                                    selectTextOnFocus
                                    style={styles.baleInput}
                                  />
                                </View>
                              ))}
                            </View>
                          </View>
                        );
                      })}

                      {addingToSheet === sheet.id ? (
                        <View style={styles.addBlock}>
                          <FieldLabel label="Add entry" hint="SL No. continues automatically" />
                          {(sheetDrafts[sheet.id] ?? []).map((draft, index) => (
                            <View key={`add-${index}`} style={styles.draftCard}>
                              <TextField
                                label="LR No. (15 digits)"
                                keyboardType="number-pad"
                                maxLength={15}
                                value={draft.lrNo}
                                onChangeText={(value) =>
                                  setSheetDrafts((current) =>
                                    Object.fromEntries(
                                      Object.entries(current).map(([key, list]) => [
                                        key,
                                        key !== sheet.id
                                          ? list
                                          : list.map((item, position) =>
                                              position === index
                                                ? {
                                                    ...item,
                                                    lrNo: value.replace(/\D/g, "").slice(0, 15),
                                                  }
                                                : item
                                            ),
                                      ])
                                    )
                                  )
                                }
                              />
                              <TextField
                                label="NAG No. (packages)"
                                keyboardType="number-pad"
                                maxLength={3}
                                value={draft.nagNo}
                                onChangeText={(value) =>
                                  setSheetDrafts((current) =>
                                    Object.fromEntries(
                                      Object.entries(current).map(([key, list]) => [
                                        key,
                                        key !== sheet.id
                                          ? list
                                          : list.map((item, position) =>
                                              position === index
                                                ? {
                                                    ...item,
                                                    nagNo: value.replace(/\D/g, "").slice(0, 3),
                                                  }
                                                : item
                                            ),
                                      ])
                                    )
                                  )
                                }
                              />
                            </View>
                          ))}
                          <View style={styles.rowActions}>
                            <PrimaryButton
                              label="Add row"
                              variant="soft"
                              compact
                              onPress={() =>
                                setSheetDrafts((current) => ({
                                  ...current,
                                  [sheet.id]: [
                                    ...(current[sheet.id] ?? []),
                                    { lrNo: "", nagNo: "" },
                                  ],
                                }))
                              }
                            />
                            <PrimaryButton
                              label="Save entries"
                              compact
                              loading={saving}
                              onPress={() => void handleAddEntries(sheet)}
                            />
                          </View>
                          <Pressable
                            onPress={() => {
                              setAddingToSheet(null);
                              setSheetDrafts((current) => ({ ...current, [sheet.id]: [] }));
                            }}
                            style={styles.cancelLink}
                          >
                            <Text style={styles.cancelText}>Cancel</Text>
                          </Pressable>
                        </View>
                      ) : (
                        <PrimaryButton
                          label="Add entry to this sheet"
                          variant="outline"
                          compact
                          icon={<Plus size={16} color={colors.primaryDark} />}
                          onPress={() => {
                            setSaveError(null);
                            setAddingToSheet(sheet.id);
                            setSheetDrafts((current) => ({
                              ...current,
                              [sheet.id]: current[sheet.id]?.length
                                ? current[sheet.id]
                                : [{ lrNo: "", nagNo: "" }],
                            }));
                          }}
                        />
                      )}

                      <PrimaryButton
                        label="Save bale details"
                        compact
                        loading={saving}
                        onPress={() => void handleSaveBales(sheet)}
                      />
                    </View>
                  ))
                )}
              </>
            )}
          </>
        ) : (
          <>
            <SectionHeader title="Choose report date" />
            <Pressable
              onPress={() => setCalendarVisible(true)}
              style={styles.dateTrigger}
              accessibilityRole="button"
            >
              <View style={styles.dateIcon}>
                <CalendarDays size={20} color={colors.primaryDark} />
              </View>
              <View style={styles.dateTriggerText}>
                <Text style={styles.dateValue}>{formatDisplayDate(reportDate)}</Text>
                <Text style={styles.dateHint}>Tap to open calendar</Text>
              </View>
              <Text style={styles.changeText}>Change</Text>
            </Pressable>

            <ErrorBanner message={reportError} />
            {reportLoading ? (
              <ActivityIndicator color={colors.primary} style={styles.spinner} />
            ) : report ? (
              <>
                <SectionHeader title="Claimed" actionLabel={`${report.claimed.length} entry(s)`} />
                {report.claimed.length === 0 ? (
                  <EmptyState title="No claimed entries" message="No fully filled entries for this date." />
                ) : (
                  <View style={styles.card}>
                    {report.claimed.map((row, index) => (
                      <ReportRow key={`c-${index}`} row={row} tone="claimed" />
                    ))}
                  </View>
                )}

                <SectionHeader
                  title="Unclaimed"
                  actionLabel={`${report.unclaimed.length} entry(s)`}
                />
                {report.unclaimed.length === 0 ? (
                  <EmptyState title="No unclaimed entries" message="All entries for this date are claimed." />
                ) : (
                  <View style={styles.card}>
                    {report.unclaimed.map((row, index) => (
                      <ReportRow key={`u-${index}`} row={row} tone="unclaimed" />
                    ))}
                  </View>
                )}
              </>
            ) : null}
          </>
        )}
      </ScrollView>

      <CalendarPicker
        visible={calendarVisible}
        value={reportDate}
        onSelect={setReportDate}
        onClose={() => setCalendarVisible(false)}
      />
    </SafeAreaView>
  );
}

function ReportRow({
  row,
  tone,
}: {
  row: TransportReportRow;
  tone: "claimed" | "unclaimed";
}) {
  return (
    <View style={styles.reportRow}>
      <View style={styles.reportColumns}>
        <Text style={styles.reportSl}>{row.slNo}</Text>
        <Text style={styles.reportLr}>{row.lrNo}</Text>
        <Text style={styles.reportName} numberOfLines={2}>
          {row.transportName}
        </Text>
      </View>
      <Text style={styles.reportSub}>
        Sheet #{row.sheetSerialId} · {row.managerName}
      </Text>
      {tone === "unclaimed" ? <View style={styles.reportDivider} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: colors.canvas,
  },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
    gap: spacing.xl,
  },
  spinner: {
    marginVertical: spacing.xxl,
  },
  segment: {
    flexDirection: "row",
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: 4,
    gap: 4,
  },
  segmentButton: {
    flex: 1,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.sm,
    alignItems: "center",
  },
  segmentActive: {
    backgroundColor: colors.primary,
  },
  segmentText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.muted,
  },
  segmentTextActive: {
    color: colors.white,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadow.soft,
  },
  metaRow: {
    flexDirection: "row",
    gap: spacing.md,
  },
  metaItem: {
    flex: 1,
    gap: spacing.xs,
  },
  readOnlyPill: {
    minHeight: 42,
    borderRadius: radii.md,
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  readOnlyText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.body,
  },
  divider: {
    height: 1,
    backgroundColor: colors.lineSoft,
    marginVertical: spacing.xs,
  },
  hint: {
    fontSize: 11.5,
    color: colors.faint,
    lineHeight: 16,
  },
  draftCard: {
    backgroundColor: colors.primaryTint,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: spacing.md,
    gap: spacing.sm,
  },
  draftHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  slBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radii.pill,
    paddingVertical: 4,
    paddingHorizontal: spacing.md,
  },
  slText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.primaryDark,
    letterSpacing: 0.4,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingBottom: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.lineSoft,
  },
  sheetIcon: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetHeaderText: {
    flex: 1,
  },
  sheetTitle: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.ink,
  },
  sheetMeta: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
  },
  entryCard: {
    backgroundColor: colors.canvas,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  entryTop: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  lrText: {
    flex: 1,
    fontSize: 13,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: 0.4,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radii.pill,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm + 2,
  },
  statusClaimed: {
    backgroundColor: colors.successSoft,
  },
  statusUnclaimed: {
    backgroundColor: colors.warningSoft,
  },
  statusText: {
    fontSize: 10.5,
    fontWeight: "800",
  },
  statusTextClaimed: {
    color: colors.success,
  },
  statusTextUnclaimed: {
    color: colors.warning,
  },
  entryMeta: {
    fontSize: 11.5,
    color: colors.muted,
  },
  baleGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  baleBox: {
    width: 68,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    alignItems: "center",
  },
  baleIndex: {
    fontSize: 9.5,
    fontWeight: "700",
    color: colors.faint,
  },
  baleInput: {
    width: "100%",
    textAlign: "center",
    fontSize: 14,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: 1,
    paddingVertical: 2,
  },
  addBlock: {
    backgroundColor: colors.primaryTint,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.sm,
  },
  rowActions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  cancelLink: {
    alignSelf: "center",
    paddingVertical: spacing.xs,
  },
  cancelText: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.muted,
  },
  dateTrigger: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadow.soft,
  },
  dateIcon: {
    width: 44,
    height: 44,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  dateTriggerText: {
    flex: 1,
  },
  dateValue: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.ink,
  },
  dateHint: {
    fontSize: 11.5,
    color: colors.muted,
    marginTop: 2,
  },
  changeText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.primary,
  },
  reportRow: {
    paddingVertical: spacing.sm + 2,
  },
  reportColumns: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  reportSl: {
    width: 34,
    fontSize: 12,
    fontWeight: "800",
    color: colors.muted,
    textAlign: "center",
  },
  reportLr: {
    width: 132,
    fontSize: 13,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: 0.3,
  },
  reportName: {
    flex: 1,
    fontSize: 13,
    fontWeight: "600",
    color: colors.body,
  },
  reportSub: {
    fontSize: 10.5,
    color: colors.faint,
    marginLeft: 34 + spacing.md,
    marginTop: 2,
  },
  reportDivider: {
    height: 1,
    backgroundColor: colors.lineSoft,
    marginTop: spacing.sm,
  },
});
