import React, { useCallback, useEffect, useState } from "react";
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
  CheckCircle2,
  ChevronRight,
  ClipboardEdit,
  Clock3,
  FileCheck,
  Lock,
  PackageCheck,
  Plus,
  Save,
  Trash2,
  Truck,
} from "lucide-react-native";

import { ManagerFoldingScreen } from "./ManagerFoldingScreen";
import { ManagerGssScreen } from "./ManagerGssScreen";
import { ManagerGrnScreen } from "./ManagerGrnScreen";
import { PrimaryButton } from "../../components/Buttons";
import { EmptyState } from "../../components/EmptyState";
import { ErrorBanner, FieldLabel, TextField } from "../../components/Form";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { SelectField, type SelectOption } from "../../components/SelectSheet";
import { colors, radii, shadow, spacing } from "../../constants/theme";
import { useToast } from "../../context/ToastContext";
import { data } from "../../services/data";
import type { TransportName, TransportSheet } from "../../types";
import { errorMessage } from "../../utils/format";

type DraftEntry = { lrNo: string; nagNo: string; baleNos: string[] };

function resizeBaleNos(current: string[], nagNoText: string): string[] {
  const count = Math.min(100, Number.parseInt(nagNoText.replace(/\D/g, ""), 10) || 0);
  return Array.from({ length: count }, (_, index) => current[index] ?? "");
}

function formatSheetDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function ManagerManageScreen() {
  const { showToast } = useToast();
  const [view, setView] = useState<"options" | "transport" | "grn" | "gss" | "folding">("options");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [transportAllowed, setTransportAllowed] = useState(false);
  const [grnAllowed, setGrnAllowed] = useState(false);
  const [gssAllowed, setGssAllowed] = useState(false);
  const [foldingAllowed, setFoldingAllowed] = useState(false);
  const [names, setNames] = useState<TransportName[]>([]);
  const [sheets, setSheets] = useState<TransportSheet[]>([]);
  const [selectedNameId, setSelectedNameId] = useState<string | null>(null);
  const [draftEntries, setDraftEntries] = useState<DraftEntry[]>([{ lrNo: "", nagNo: "", baleNos: [] }]);
  const [baleDrafts, setBaleDrafts] = useState<Record<string, string[]>>({});
  const [addingToSheet, setAddingToSheet] = useState<string | null>(null);
  const [sheetDrafts, setSheetDrafts] = useState<Record<string, DraftEntry[]>>({});
  const [sheetIdInput, setSheetIdInput] = useState("");
  const [openedSerial, setOpenedSerial] = useState<number | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [lookupLoading, setLookupLoading] = useState(false);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const [home, namesResult, sheetsResult] = await Promise.all([
        data.managerHome(),
        data.transportNames(),
        data.transportSheets(),
      ]);
      setTransportAllowed(
        home.assignments.some(
          (assignment) => assignment.workStep.trim().toLowerCase() === "transport"
        )
      );
      setGrnAllowed(
        home.assignments.some(
          (assignment) => assignment.workStep.trim().toLowerCase() === "grn"
        )
      );
      setGssAllowed(
        home.assignments.some(
          (assignment) => assignment.workStep.trim().toLowerCase() === "gss"
        )
      );
      setFoldingAllowed(
        home.assignments.some(
          (assignment) => assignment.workStep.trim().toLowerCase() === "folding"
        )
      );
      setNames(namesResult);
      setSheets(sheetsResult);
      setBaleDrafts({});
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const nameOptions: SelectOption[] = names.map((name) => ({
    value: name.id,
    label: name.name,
  }));
  const nextSerial = sheets.reduce((max, sheet) => Math.max(max, sheet.serialId), 0) + 1;

  const validateDraftEntries = (
    entries: DraftEntry[],
    knownSheets: TransportSheet[]
  ): { lrNo: string; nagNo: number; baleNos: string[] }[] => {
    const used = new Set(
      knownSheets.flatMap((sheet) => sheet.entries.map((entry) => entry.lrNo))
    );
    const seen = new Set<string>();
    const parsed: { lrNo: string; nagNo: number; baleNos: string[] }[] = [];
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
      const baleNos = resizeBaleNos(draft.baleNos, draft.nagNo);
      if (baleNos.some((value) => value !== "" && !/^\d{1,6}$/.test(value))) {
        throw new Error(`Each filled Bale No. for LR No. ${lrNo} must be 1 to 6 digits.`);
      }
      parsed.push({ lrNo, nagNo, baleNos });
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
      setDraftEntries([{ lrNo: "", nagNo: "", baleNos: [] }]);
      await load(true);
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

  const setBaleValue = (
    sheet: TransportSheet,
    entryId: string,
    index: number,
    value: string
  ) => {
    const cleaned = value.replace(/\D/g, "").slice(0, 6);
    setBaleDrafts((current) => {
      const entry = sheet.entries.find((candidate) => candidate.id === entryId);
      const list = current[entryId] ?? (entry ? [...entry.baleNos] : []);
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
          if (value !== "" && !/^\d{1,6}$/.test(value)) {
            throw new Error(`Each filled Bale No. for LR No. ${entry.lrNo} must be 1 to 6 digits.`);
          }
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
      await load(true);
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
      await load(true);
      showToast(`Entries added to sheet #${sheet.serialId}.`, "success");
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const handleOpenSheetById = async () => {
    setLookupError(null);
    const serial = Number.parseInt(sheetIdInput.replace(/\D/g, ""), 10);
    if (!Number.isInteger(serial) || serial < 1) {
      setLookupError("Enter a valid sheet ID number.");
      return;
    }
    setLookupLoading(true);
    try {
      const sheet = await data.transportSheetBySerial(serial);
      if (!sheet) {
        setLookupError(`Sheet #${serial} was not found for your account.`);
        return;
      }
      setSheets((current) => {
        const without = current.filter((item) => item.id !== sheet.id);
        return [sheet, ...without];
      });
      setBaleDrafts({});
      setOpenedSerial(sheet.serialId);
      setSaveError(null);
    } catch (error) {
      setLookupError(errorMessage(error));
    } finally {
      setLookupLoading(false);
    }
  };

  const updateSheetDraft = (
    sheetId: string,
    index: number,
    field: keyof DraftEntry,
    value: string
  ) => {
    setSheetDrafts((current) => ({
      ...current,
      [sheetId]: (current[sheetId] ?? []).map((item, position) => {
        if (position !== index) return item;
        if (field === "lrNo") {
          return { ...item, lrNo: value.replace(/\D/g, "").slice(0, 15) };
        }
        const nagNo = value.replace(/\D/g, "").slice(0, 3);
        return { ...item, nagNo, baleNos: resizeBaleNos(item.baleNos, nagNo) };
      }),
    }));
  };

  if (view === "grn") {
    return <ManagerGrnScreen onBack={() => setView("options")} />;
  }
  if (view === "gss") {
    return <ManagerGssScreen onBack={() => setView("options")} />;
  }
  if (view === "folding") {
    return <ManagerFoldingScreen onBack={() => setView("options")} />;
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      {view === "options" ? (
        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <ScreenHeader
            title="Manage"
            subtitle="Work options assigned by your admin"
            border={false}
          />
          {loading ? (
            <ActivityIndicator color={colors.primary} style={styles.spinner} />
          ) : loadError ? (
            <View>
              <ErrorBanner message={loadError} />
              <PrimaryButton label="Try again" variant="outline" compact onPress={() => void load()} />
            </View>
          ) : (
            <>
              <View style={styles.headingBlock}>
                <Text style={styles.eyebrow}>MANAGE OPTIONS</Text>
                <Text style={styles.heading}>Choose an option</Text>
                <Text style={styles.description}>
                  Options allowed by your admin are active; others are shown as disabled.
                </Text>
              </View>
              {transportAllowed ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Transport"
                  onPress={() => {
                    setSaveError(null);
                    setView("transport");
                  }}
                  style={({ pressed }) => [
                    styles.roleCard,
                    { borderColor: pressed ? colors.primary : colors.line, opacity: pressed ? 0.86 : 1 },
                  ]}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.primarySoft }]}>
                    <Truck size={27} color={colors.primary} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitle}>Transport</Text>
                    <Text style={styles.roleDescription}>
                      Transport sheets, LR numbers and bale details
                    </Text>
                  </View>
                  <View style={styles.arrow}>
                    <ChevronRight size={19} color={colors.muted} strokeWidth={2.2} />
                  </View>
                </Pressable>
              ) : (
                <View
                  accessibilityRole="button"
                  accessibilityLabel="Transport disabled"
                  accessibilityState={{ disabled: true }}
                  style={styles.roleCardDisabled}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.lineSoft }]}>
                    <Lock size={24} color={colors.disabled} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitleDisabled}>Transport</Text>
                    <Text style={styles.roleDescription}>
                      Disabled · Ask your admin to allow Transport access
                    </Text>
                  </View>
                </View>
              )}

              {grnAllowed ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="GRN"
                  onPress={() => {
                    setSaveError(null);
                    setView("grn");
                  }}
                  style={({ pressed }) => [
                    styles.roleCard,
                    { borderColor: pressed ? colors.primary : colors.line, opacity: pressed ? 0.86 : 1 },
                  ]}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.primarySoft }]}>
                    <PackageCheck size={27} color={colors.primary} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitle}>GRN</Text>
                    <Text style={styles.roleDescription}>
                      Goods Receipt Notes, bales, items and shades
                    </Text>
                  </View>
                  <View style={styles.arrow}>
                    <ChevronRight size={19} color={colors.muted} strokeWidth={2.2} />
                  </View>
                </Pressable>
              ) : (
                <View
                  accessibilityRole="button"
                  accessibilityLabel="GRN disabled"
                  accessibilityState={{ disabled: true }}
                  style={styles.roleCardDisabled}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.lineSoft }]}>
                    <Lock size={24} color={colors.disabled} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitleDisabled}>GRN</Text>
                    <Text style={styles.roleDescription}>
                      Disabled · Ask your admin to allow GRN access
                    </Text>
                  </View>
                </View>
              )}

              {gssAllowed ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="GSS"
                  onPress={() => {
                    setSaveError(null);
                    setView("gss");
                  }}
                  style={({ pressed }) => [
                    styles.roleCard,
                    { borderColor: pressed ? colors.primary : colors.line, opacity: pressed ? 0.86 : 1 },
                  ]}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.primarySoft }]}>
                    <FileCheck size={27} color={colors.primary} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitle}>GSS</Text>
                    <Text style={styles.roleDescription}>
                      Lot series, meters and GSS entries
                    </Text>
                  </View>
                  <View style={styles.arrow}>
                    <ChevronRight size={19} color={colors.muted} strokeWidth={2.2} />
                  </View>
                </Pressable>
              ) : (
                <View
                  accessibilityRole="button"
                  accessibilityLabel="GSS disabled"
                  accessibilityState={{ disabled: true }}
                  style={styles.roleCardDisabled}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.lineSoft }]}>
                    <Lock size={24} color={colors.disabled} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitleDisabled}>GSS</Text>
                    <Text style={styles.roleDescription}>
                      Disabled · Ask your admin to allow GSS access
                    </Text>
                  </View>
                </View>
              )}

              {foldingAllowed ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Manage Folding"
                  onPress={() => {
                    setSaveError(null);
                    setView("folding");
                  }}
                  style={({ pressed }) => [
                    styles.roleCard,
                    { borderColor: pressed ? colors.primary : colors.line, opacity: pressed ? 0.86 : 1 },
                  ]}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.primarySoft }]}>
                    <ClipboardEdit size={27} color={colors.primary} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitle}>Manage Folding</Text>
                    <Text style={styles.roleDescription}>
                      Search a completed lot and update completed / unfinished folding
                    </Text>
                  </View>
                  <View style={styles.arrow}>
                    <ChevronRight size={19} color={colors.muted} strokeWidth={2.2} />
                  </View>
                </Pressable>
              ) : (
                <View
                  accessibilityRole="button"
                  accessibilityLabel="Manage Folding disabled"
                  accessibilityState={{ disabled: true }}
                  style={styles.roleCardDisabled}
                >
                  <View style={[styles.roleIcon, { backgroundColor: colors.lineSoft }]}>
                    <Lock size={24} color={colors.disabled} strokeWidth={2} />
                  </View>
                  <View style={styles.roleText}>
                    <Text style={styles.roleTitleDisabled}>Manage Folding</Text>
                    <Text style={styles.roleDescription}>
                      Disabled · Ask your admin to allow Folding access
                    </Text>
                  </View>
                </View>
              )}

              {!transportAllowed && !grnAllowed && !gssAllowed && !foldingAllowed ? (
                <EmptyState
                  title="No work options assigned"
                  message="Ask your admin to assign Transport, GRN, GSS or Folding to your account."
                />
              ) : null}
            </>
          )}
        </ScrollView>
      ) : (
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
                void load(true);
              }}
            />
          }
        >
          <ScreenHeader
            title="Transport"
            subtitle="Sheets, LR numbers and bale details"
            onBack={() => setView("options")}
          />
          {loadError ? (
            <View>
              <ErrorBanner message={loadError} />
              <PrimaryButton label="Try again" variant="outline" compact onPress={() => void load()} />
            </View>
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
                    <FieldLabel label="Date & time" hint="Automatic" />
                    <View style={styles.readOnlyPill}>
                      <Text style={styles.readOnlyText}>
                        {formatSheetDateTime(new Date().toISOString())}
                      </Text>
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
                              ? {
                                  ...item,
                                  nagNo: value.replace(/\D/g, "").slice(0, 3),
                                  baleNos: resizeBaleNos(
                                    item.baleNos,
                                    value.replace(/\D/g, "").slice(0, 3)
                                  ),
                                }
                              : item
                          )
                        )
                      }
                    />
                    <BaleBoxFields
                      values={draft.baleNos}
                      onChange={(boxIndex, text) =>
                        setDraftEntries((current) =>
                          current.map((item, position) =>
                            position === index
                              ? {
                                  ...item,
                                  baleNos: item.baleNos.map((value, b) =>
                                    b === boxIndex ? text.replace(/\D/g, "").slice(0, 6) : value
                                  ),
                                }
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
                    setDraftEntries((current) => [...current, { lrNo: "", nagNo: "", baleNos: [] }])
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

              <SectionHeader title="Open saved sheet by ID" />
              <View style={styles.card}>
                <TextField
                  label="Sheet ID"
                  hint="Enter the number after #"
                  placeholder="e.g. 12"
                  keyboardType="number-pad"
                  maxLength={8}
                  value={sheetIdInput}
                  onChangeText={(value) => {
                    setSheetIdInput(value.replace(/\D/g, ""));
                    setLookupError(null);
                  }}
                />
                <ErrorBanner message={lookupError} />
                <View style={styles.rowActions}>
                  <PrimaryButton
                    label="Open sheet"
                    compact
                    loading={lookupLoading}
                    onPress={() => void handleOpenSheetById()}
                  />
                  {openedSerial !== null ? (
                    <PrimaryButton
                      label="Show all sheets"
                      variant="outline"
                      compact
                      onPress={() => {
                        setOpenedSerial(null);
                        setLookupError(null);
                      }}
                    />
                  ) : null}
                </View>
                <Text style={styles.hint}>
                  Reopen your sheet on any later day to fill remaining bale numbers or add more LR entries.
                </Text>
              </View>

              <SectionHeader
                title="Saved sheets"
                actionLabel={
                  openedSerial !== null ? `Showing Sheet #${openedSerial}` : `${sheets.length} sheet(s)`
                }
              />
              {sheets.length === 0 ? (
                <EmptyState
                  title="No sheets yet"
                  message="Save a sheet above to start recording LR and bale numbers."
                />
              ) : (
                sheets
                  .filter((sheet) => openedSerial === null || sheet.serialId === openedSerial)
                  .map((sheet) => (
                  <View key={sheet.id} style={styles.card}>
                    <View style={styles.sheetHeader}>
                      <View style={styles.sheetIcon}>
                        <Truck size={18} color={colors.primaryDark} />
                      </View>
                      <View style={styles.sheetHeaderText}>
                        <Text style={styles.sheetTitle}>Sheet #{sheet.serialId}</Text>
                        <Text style={styles.sheetMeta}>
                          {formatSheetDateTime(sheet.sheetAt)} · {sheet.transportName}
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
                                <CheckCircle2 size={12} color={colors.success} strokeWidth={2.4} />
                              ) : (
                                <Clock3 size={12} color={colors.warning} strokeWidth={2.4} />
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
                                    setBaleValue(sheet, entry.id, index, text)
                                  }
                                  placeholder="000000"
                                  placeholderTextColor={colors.faint}
                                  keyboardType="number-pad"
                                  maxLength={6}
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
                                updateSheetDraft(sheet.id, index, "lrNo", value)
                              }
                            />
                            <TextField
                              label="NAG No. (packages)"
                              keyboardType="number-pad"
                              maxLength={3}
                              value={draft.nagNo}
                              onChangeText={(value) =>
                                updateSheetDraft(sheet.id, index, "nagNo", value)
                              }
                            />
                            <BaleBoxFields
                              values={draft.baleNos}
                              onChange={(boxIndex, text) =>
                                setSheetDrafts((current) => ({
                                  ...current,
                                  [sheet.id]: (current[sheet.id] ?? []).map(
                                    (item, position) =>
                                      position === index
                                        ? {
                                            ...item,
                                            baleNos: item.baleNos.map((value, box) =>
                                              box === boxIndex
                                                ? text.replace(/\D/g, "").slice(0, 6)
                                                : value
                                            ),
                                          }
                                        : item
                                  ),
                                }))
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
                                  { lrNo: "", nagNo: "", baleNos: [] },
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
                              : [{ lrNo: "", nagNo: "", baleNos: [] }],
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
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

function BaleBoxFields({
  values,
  onChange,
}: {
  values: string[];
  onChange: (index: number, value: string) => void;
}) {
  if (values.length === 0) return null;
  return (
    <View style={styles.baleFieldBlock}>
      <FieldLabel label="Bale Nos." hint="Up to 6 digits each" />
      <View style={styles.baleGrid}>
        {values.map((value, index) => (
          <View key={`draft-bale-${index}`} style={styles.baleBox}>
            <Text style={styles.baleIndex}>{index + 1}</Text>
            <TextInput
              value={value}
              onChangeText={(text) => onChange(index, text)}
              placeholder="000000"
              placeholderTextColor={colors.faint}
              keyboardType="number-pad"
              maxLength={6}
              selectTextOnFocus
              style={styles.baleInput}
            />
          </View>
        ))}
      </View>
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
  headingBlock: {
    marginBottom: spacing.md,
  },
  eyebrow: {
    fontSize: 10,
    letterSpacing: 1.1,
    color: colors.primary,
    fontWeight: "800",
    marginBottom: spacing.sm,
  },
  heading: {
    fontSize: 28,
    lineHeight: 35,
    color: colors.ink,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  description: {
    marginTop: spacing.sm,
    fontSize: 12.5,
    lineHeight: 19,
    color: colors.muted,
    maxWidth: 320,
  },
  roleCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    padding: spacing.lg,
    minHeight: 92,
    borderRadius: radii.lg,
    borderWidth: 1,
    backgroundColor: colors.surface,
  },
  roleCardDisabled: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.lg,
    padding: spacing.lg,
    minHeight: 92,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    backgroundColor: colors.canvas,
    opacity: 0.75,
  },
  roleTitleDisabled: {
    fontSize: 21,
    fontWeight: "800",
    color: colors.disabled,
    letterSpacing: -0.4,
  },
  roleIcon: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  roleText: {
    flex: 1,
  },
  roleTitle: {
    fontSize: 21,
    fontWeight: "800",
    color: colors.ink,
    letterSpacing: -0.4,
  },
  roleDescription: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.muted,
    marginTop: 2,
  },
  arrow: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: colors.lineSoft,
    alignItems: "center",
    justifyContent: "center",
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
    fontSize: 12.5,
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
  baleFieldBlock: {
    gap: spacing.sm,
  },
  baleGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  baleBox: {
    width: 82,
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
});
