import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { CheckCircle2 } from "lucide-react-native";

import { PrimaryButton } from "../../components/Buttons";
import { ErrorBanner, FieldLabel, TextField } from "../../components/Form";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { colors, radii, shadow, spacing } from "../../constants/theme";
import { useToast } from "../../context/ToastContext";
import { data } from "../../services/data";
import type { CompletedLotFolding } from "../../types";
import { errorMessage } from "../../utils/format";

function formatDateTime(iso: string): string {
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

export function ManagerFoldingScreen({ onBack }: { onBack: () => void }) {
  const { showToast } = useToast();
  const [lotNo, setLotNo] = useState("");
  const [searching, setSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [record, setRecord] = useState<CompletedLotFolding | null>(null);
  const [completedInput, setCompletedInput] = useState("");
  const [unfinishedInput, setUnfinishedInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = lotNo.trim();
    let cancelled = false;

    if (!trimmed) {
      setRecord(null);
      setLookupError(null);
      setSaveError(null);
      setSearching(false);
      return () => {
        cancelled = true;
      };
    }

    setSearching(true);
    setLookupError(null);
    setSaveError(null);
    setRecord(null);

    const timer = setTimeout(async () => {
      try {
        const found = await data.completedLotFolding(trimmed);
        if (cancelled) return;
        if (!found) {
          setLookupError("No completed lot with folding found for this lot number.");
          return;
        }
        setRecord(found);
        setCompletedInput(String(found.completedFolding));
        setUnfinishedInput(String(found.unfinishedFolding));
      } catch (error) {
        if (!cancelled) setLookupError(errorMessage(error));
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 400);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lotNo]);

  async function handleSave() {
    if (!record) return;
    setSaveError(null);
    if (!/^\d+$/.test(completedInput.trim()) || !/^\d+$/.test(unfinishedInput.trim())) {
      setSaveError(`Enter whole numbers from 0 to ${record.quantity}.`);
      return;
    }
    const completed = Number(completedInput);
    const unfinished = Number(unfinishedInput);
    if (completed + unfinished !== record.quantity) {
      setSaveError(
        `Completed folding and unfinished folding must add up to ${record.quantity} pcs.`
      );
      return;
    }
    setSaving(true);
    try {
      const updated = await data.updateCompletedLotFolding(record.lotId, {
        completedFolding: completed,
        unfinishedFolding: unfinished,
      });
      setRecord(updated);
      setCompletedInput(String(updated.completedFolding));
      setUnfinishedInput(String(updated.unfinishedFolding));
      showToast(
        updated.fullyCompleted
          ? `Lot ${updated.lotNo} fully completed.`
          : `Lot ${updated.lotNo} folding updated.`,
        "success"
      );
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenHeader
          title="Manage Folding"
          subtitle="Update completed and unfinished folding"
          onBack={onBack}
        />

        <View style={styles.card}>
          <SectionHeader title="Find completed lot" />
          <TextField
            label="Lot number"
            required
            hint="Appears automatically as you type"
            placeholder="e.g. 0000"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={40}
            value={lotNo}
            onChangeText={setLotNo}
          />
          {searching && !record ? (
            <ActivityIndicator color={colors.primary} style={styles.spinner} />
          ) : null}
          {lookupError ? <ErrorBanner message={lookupError} /> : null}
          {!record && !lookupError && !searching ? (
            <Text style={styles.hint}>
              Enter the lot number of a finished lot to update its completed and unfinished folding pieces.
            </Text>
          ) : null}
        </View>

        {record ? (
          <View style={styles.card}>
            <SectionHeader
              title={`Lot ${record.lotNo}`}
              actionLabel={record.fullyCompleted ? "Fully completed" : `${record.unfinishedFolding} unfinished`}
            />
            <View style={styles.metaRow}>
              <View style={styles.metaItem}>
                <FieldLabel label="Date" hint="Automatic · last updated" />
                <View style={styles.readOnlyPill}>
                  <Text style={styles.readOnlyText}>{formatDateTime(record.updatedAt)}</Text>
                </View>
              </View>
              <View style={styles.metaItem}>
                <FieldLabel label="Total quantity" hint="Lot pcs" />
                <View style={styles.readOnlyPill}>
                  <Text style={styles.readOnlyText}>{record.quantity} pcs</Text>
                </View>
              </View>
            </View>

            {record.fullyCompleted ? (
              <View style={styles.completedBadge}>
                <CheckCircle2 size={14} color={colors.success} />
                <Text style={styles.completedBadgeText}>Fully completed</Text>
              </View>
            ) : null}

            <Text style={styles.hint}>Last updated by {record.employeeName}</Text>

            <View style={styles.twoColumns}>
              <TextField
                label="Completed folding"
                required
                hint="Enter total completed"
                keyboardType="number-pad"
                maxLength={7}
                value={completedInput}
                onChangeText={(value) => {
                  const cleaned = value.replace(/\D/g, "").slice(0, 7);
                  setCompletedInput(cleaned);
                  setUnfinishedInput(
                    cleaned === ""
                      ? ""
                      : String(Math.max(0, record.quantity - Number(cleaned)))
                  );
                  setSaveError(null);
                }}
                containerStyle={styles.columnField}
              />
              <TextField
                label="Unfinished folding"
                required
                hint="Auto when completed changes"
                keyboardType="number-pad"
                maxLength={7}
                value={unfinishedInput}
                onChangeText={(value) => {
                  const cleaned = value.replace(/\D/g, "").slice(0, 7);
                  setUnfinishedInput(cleaned);
                  setCompletedInput(
                    cleaned === ""
                      ? ""
                      : String(Math.max(0, record.quantity - Number(cleaned)))
                  );
                  setSaveError(null);
                }}
                containerStyle={styles.columnField}
              />
            </View>

            {saveError ? <ErrorBanner message={saveError} /> : null}

            <PrimaryButton
              label="Save folding update"
              icon={<CheckCircle2 size={17} color={colors.white} />}
              loading={saving}
              onPress={() => void handleSave()}
              disabled={saving}
            />

            <Text style={styles.hint}>
              Both fields are editable and must add up to {record.quantity} pcs. Enter {record.quantity} in Completed folding to make Unfinished folding 0. The lot cycle is already finished and this lot number can be reused; updates appear in the Completed report and activity history.
            </Text>
          </View>
        ) : null}

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: {
    paddingHorizontal: spacing.xl,
    paddingBottom: spacing.xxl,
    gap: spacing.xl,
  },
  spinner: { marginVertical: spacing.md },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: spacing.lg,
    gap: spacing.md,
    ...shadow.soft,
  },
  metaRow: { flexDirection: "row", gap: spacing.md },
  metaItem: { flex: 1, gap: spacing.xs },
  readOnlyPill: {
    minHeight: 42,
    borderRadius: radii.md,
    backgroundColor: colors.canvas,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    justifyContent: "center",
    paddingHorizontal: spacing.md,
  },
  readOnlyText: { fontSize: 12, fontWeight: "700", color: colors.body },
  twoColumns: { flexDirection: "row", gap: spacing.sm },
  columnField: { flex: 1 },
  hint: { fontSize: 11, lineHeight: 16, color: colors.muted },
  completedBadge: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 5,
    backgroundColor: colors.successSoft,
    borderRadius: radii.pill,
    paddingVertical: 5,
    paddingHorizontal: spacing.md,
  },
  completedBadgeText: { fontSize: 11, fontWeight: "800", color: colors.success },
});
