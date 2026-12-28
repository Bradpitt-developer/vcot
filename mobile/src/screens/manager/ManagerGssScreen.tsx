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
import { CheckCircle2, FileCheck, Plus, Search, Trash2 } from "lucide-react-native";

import { PrimaryButton } from "../../components/Buttons";
import { ErrorBanner, FieldLabel, TextField } from "../../components/Form";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { SelectField, type SelectOption } from "../../components/SelectSheet";
import { colors, radii, shadow, spacing } from "../../constants/theme";
import { useToast } from "../../context/ToastContext";
import { data } from "../../services/data";
import type { Gss, GssConfig, GssMeterOption } from "../../types";
import { errorMessage } from "../../utils/format";

type DraftRow = {
  key: string;
  grnShadeId: string;
  grnNo: string;
  baleNo: string;
  itemCode: string;
  shadeNo: string;
  meter: number;
  unit: string;
};

function formatMeters(value: number): string {
  return Number(value.toFixed(4)).toString();
}

export function ManagerGssScreen({ onBack }: { onBack: () => void }) {
  const { showToast } = useToast();
  const [config, setConfig] = useState<GssConfig | null>(null);
  const [recent, setRecent] = useState<Gss[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [seriesId, setSeriesId] = useState<string | null>(null);
  const [itemCode, setItemCode] = useState("");
  const [shadeNo, setShadeNo] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [options, setOptions] = useState<GssMeterOption[]>([]);
  const [selectedShadeId, setSelectedShadeId] = useState<string | null>(null);

  const [draftRows, setDraftRows] = useState<DraftRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const [configResult, recentResult] = await Promise.all([
        data.gssConfig(),
        data.gss(10),
      ]);
      setConfig(configResult);
      setRecent(recentResult);
      const available = configResult.series.find((item) => item.nextLotNumber !== null);
      setSeriesId((current) =>
        current && configResult.series.some((item) => item.id === current && item.nextLotNumber !== null)
          ? current
          : (available?.id ?? null),
      );
    } catch (error) {
      setLoadError(errorMessage(error));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedSeries = config?.series.find((item) => item.id === seriesId) ?? null;
  const seriesOptions: SelectOption[] = (config?.series ?? []).map((item) => ({
    value: item.id,
    label: `Series ${item.baseNumber}`,
    hint: item.nextLotNumber === null ? "Full" : `Next lot ${item.nextLotNumber} · ${999 - item.allocatedCount} left`,
  }));

  const selectedOption = options.find((option) => option.grnShadeId === selectedShadeId) ?? null;
  const meterOptions: SelectOption[] = options.map((option) => ({
    value: option.grnShadeId,
    label: `${option.grnNo} · Bale ${option.baleNo}`,
    hint: `${option.meter} ${option.unit}`,
  }));

  const totalMeters = draftRows.reduce((sum, row) => sum + row.meter, 0);
  const nextPreviewLot =
    selectedSeries?.nextLotNumber === null || selectedSeries === null
      ? null
      : selectedSeries.nextLotNumber + draftRows.length;

  function resetRowDraft() {
    setItemCode("");
    setShadeNo("");
    setOptions([]);
    setSelectedShadeId(null);
    setLookupError(null);
  }

  async function handleFetchMeter() {
    setSaveError(null);
    setLookupError(null);
    setOptions([]);
    setSelectedShadeId(null);
    if (!itemCode.trim() || !/^[0-9]{3}$/.test(shadeNo.trim())) {
      setLookupError("Enter the Item Code and a 3-digit Shade No.");
      return;
    }
    setLookupLoading(true);
    try {
      const found = await data.gssMeterOptions(itemCode.trim().toUpperCase(), shadeNo.trim());
      if (found.length === 0) {
        setLookupError("Meter not found in GRN");
        return;
      }
      setOptions(found);
      if (found.length === 1) setSelectedShadeId(found[0].grnShadeId);
    } catch (error) {
      setLookupError(errorMessage(error));
    } finally {
      setLookupLoading(false);
    }
  }

  function handleAddRow() {
    setSaveError(null);
    if (!selectedSeries || selectedSeries.nextLotNumber === null) {
      setSaveError("Select a series with free lot numbers.");
      return;
    }
    if (!selectedOption) {
      setSaveError("Fetch the meter from GRN first.");
      return;
    }
    if (draftRows.some((row) => row.grnShadeId === selectedOption.grnShadeId)) {
      setSaveError("This GRN shade entry is already added to the GSS.");
      return;
    }
    setDraftRows((current) => [
      ...current,
      {
        key: selectedOption.grnShadeId,
        grnShadeId: selectedOption.grnShadeId,
        grnNo: selectedOption.grnNo,
        baleNo: selectedOption.baleNo,
        itemCode: selectedOption.itemCode,
        shadeNo: selectedOption.shadeNo,
        meter: selectedOption.meter,
        unit: selectedOption.unit,
      },
    ]);
    resetRowDraft();
  }

  async function handleSaveGss() {
    setSaveError(null);
    if (config?.expired) {
      setSaveError("GSS numbering has expired. Ask your admin to update the financial year.");
      return;
    }
    if (!seriesId) {
      setSaveError("Select a lot series.");
      return;
    }
    if (draftRows.length === 0) {
      setSaveError("Add at least one row before saving.");
      return;
    }
    setSaving(true);
    try {
      const created = await data.createGss(
        seriesId,
        draftRows.map((row) => ({ grnShadeId: row.grnShadeId })),
      );
      showToast(`GSS ${created.gssNo} saved.`, "success");
      setDraftRows([]);
      resetRowDraft();
      await load(true);
    } catch (error) {
      setSaveError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <ScreenHeader title="GSS" subtitle="Goods Stitching/Stock Summary" onBack={onBack} />
        <ActivityIndicator color={colors.primary} style={styles.spinner} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void load(true)}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      >
        <ScreenHeader title="GSS" subtitle="Goods Stitching/Stock Summary" onBack={onBack} />

        {loadError ? <ErrorBanner message={loadError} /> : null}

        <View style={styles.card}>
          <SectionHeader title="New GSS" />

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <FieldLabel label="GSS No." hint="Automatic" />
              <View style={styles.readOnlyPill}>
                <Text style={styles.readOnlyText}>{config?.gssNo || "—"}</Text>
              </View>
            </View>
            <View style={styles.metaItem}>
              <FieldLabel label="Date" hint="Automatic" />
              <View style={styles.readOnlyPill}>
                <Text style={styles.readOnlyText}>{config?.date || "—"}</Text>
              </View>
            </View>
          </View>

          {config?.expired ? (
            <ErrorBanner message={`GSS numbering for ${config.financialYear} is valid until ${config.validUntilMonth}. Ask your admin to update it.`} />
          ) : null}

          <SelectField
            label="Lot series"
            required
            placeholder="Choose lot series"
            value={seriesId}
            options={seriesOptions}
            onChange={(value) => {
              setSeriesId(value);
              setSaveError(null);
            }}
            emptyText="No active lot series. Ask your admin to create one."
          />

          {selectedSeries?.nextLotNumber === null ? (
            <ErrorBanner message="Selected series is full. Choose another series." />
          ) : null}

          <View style={styles.divider} />

          <TextField
            label="Item Code"
            required
            placeholder="e.g. AB102"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={40}
            value={itemCode}
            onChangeText={(value) => {
              setItemCode(value.toUpperCase().replace(/[^A-Z0-9]/g, ""));
              setOptions([]);
              setSelectedShadeId(null);
              setLookupError(null);
            }}
          />

          <TextField
            label="Shade No."
            required
            hint="3 digits, e.g. 001"
            placeholder="001"
            keyboardType="number-pad"
            maxLength={3}
            value={shadeNo}
            onChangeText={(value) => {
              setShadeNo(value.replace(/\D/g, "").slice(0, 3));
              setOptions([]);
              setSelectedShadeId(null);
              setLookupError(null);
            }}
          />

          <PrimaryButton
            label="Fetch meter from GRN"
            variant="soft"
            compact
            icon={<Search size={16} color={colors.primaryDark} />}
            loading={lookupLoading}
            onPress={() => void handleFetchMeter()}
          />

          {lookupError ? <ErrorBanner message={lookupError} /> : null}

          {options.length > 1 ? (
            <SelectField
              label="Choose GRN entry"
              required
              placeholder="Pick GRN No., Bale No. and Meter"
              value={selectedShadeId}
              options={meterOptions}
              onChange={(value) => {
                setSelectedShadeId(value);
                setSaveError(null);
              }}
              emptyText="Pick the matching GRN entry."
            />
          ) : null}

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <FieldLabel label="Meter" hint="From GRN · read-only" />
              <View style={styles.readOnlyPill}>
                <Text style={styles.readOnlyText}>
                  {selectedOption ? `${formatMeters(selectedOption.meter)} ${selectedOption.unit}` : "—"}
                </Text>
              </View>
            </View>
            <View style={styles.metaItem}>
              <FieldLabel label="Lot No." hint="Automatic on save" />
              <View style={styles.readOnlyPill}>
                <Text style={styles.readOnlyText}>
                  {nextPreviewLot === null ? "Series full" : String(nextPreviewLot)}
                </Text>
              </View>
            </View>
          </View>

          {selectedOption ? (
            <Text style={styles.hint}>
              Source: {selectedOption.grnNo} · Bale {selectedOption.baleNo}
            </Text>
          ) : null}

          <PrimaryButton
            label="Add row to GSS"
            variant="outline"
            compact
            icon={<Plus size={16} color={colors.primaryDark} />}
            onPress={handleAddRow}
          />

          {saveError ? <ErrorBanner message={saveError} /> : null}

          {draftRows.length > 0 ? (
            <PrimaryButton
              label={`Save GSS (${draftRows.length} row${draftRows.length > 1 ? "s" : ""})`}
              icon={<FileCheck size={17} color={colors.white} />}
              loading={saving}
              onPress={() => void handleSaveGss()}
            />
          ) : null}
        </View>

        {draftRows.length > 0 ? (
          <View style={styles.card}>
            <SectionHeader title="Rows in this GSS" actionLabel={`${draftRows.length} row(s)`} />
            <View style={styles.tableHead}>
              <Text style={[styles.headCell, styles.colItem]}>Item Code</Text>
              <Text style={[styles.headCell, styles.colShade]}>Shade</Text>
              <Text style={[styles.headCell, styles.colMeter]}>Meter</Text>
              <Text style={[styles.headCell, styles.colLot]}>Lot No.</Text>
            </View>
            {draftRows.map((row, index) => (
              <View key={row.key} style={styles.entryCard}>
                <View style={styles.draftHeader}>
                  <Text style={styles.rowMeta}>
                    {row.grnNo} · Bale {row.baleNo}
                  </Text>
                  <Pressable
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove row ${index + 1}`}
                    onPress={() =>
                      setDraftRows((current) => current.filter((item) => item.key !== row.key))
                    }
                  >
                    <Trash2 size={16} color={colors.danger} />
                  </Pressable>
                </View>
                <View style={styles.tableHead}>
                  <Text style={[styles.cell, styles.colItem]}>{row.itemCode}</Text>
                  <Text style={[styles.cell, styles.colShade]}>{row.shadeNo}</Text>
                  <Text style={[styles.cell, styles.colMeter]}>{formatMeters(row.meter)}</Text>
                  <Text style={[styles.cell, styles.colLot]}>
                    {selectedSeries?.nextLotNumber === null
                      ? "—"
                      : String((selectedSeries?.nextLotNumber ?? 0) + index)}
                  </Text>
                </View>
              </View>
            ))}
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Total meters</Text>
              <Text style={styles.totalValue}>{formatMeters(totalMeters)}</Text>
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <SectionHeader title="Recent GSS" actionLabel={`${recent.length} GSS`} />
          {recent.length === 0 ? (
            <Text style={styles.hint}>No GSS saved yet.</Text>
          ) : (
            recent.map((item) => (
              <View key={item.id} style={styles.entryCard}>
                <View style={styles.draftHeader}>
                  <Text style={styles.baleTitle}>{item.gssNo}</Text>
                  <View style={[styles.statusPill, item.status === "active" ? styles.statusActive : styles.statusCancelled]}>
                    <CheckCircle2 size={12} color={item.status === "active" ? colors.success : colors.warning} />
                    <Text style={[styles.statusText, item.status === "active" ? styles.statusTextActive : styles.statusTextCancelled]}>
                      {item.status === "active" ? "Active" : "Cancelled"}
                    </Text>
                  </View>
                </View>
                <Text style={styles.rowMeta}>
                  {item.gssDate} · {item.rowCount} row{item.rowCount > 1 ? "s" : ""} · {formatMeters(item.totalMeters)} mtrs
                </Text>
              </View>
            ))
          )}
        </View>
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
  spinner: { marginVertical: spacing.xxl },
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
  readOnlyText: { fontSize: 12.5, fontWeight: "700", color: colors.body },
  divider: { height: 1, backgroundColor: colors.lineSoft, marginVertical: spacing.xs },
  hint: { fontSize: 11.5, color: colors.faint, lineHeight: 16 },
  draftHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tableHead: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  headCell: { fontSize: 10, fontWeight: "800", color: colors.faint, letterSpacing: 0.4 },
  cell: { fontSize: 12, fontWeight: "700", color: colors.ink },
  colItem: { flex: 1.2 },
  colShade: { flex: 0.7 },
  colMeter: { flex: 0.9 },
  colLot: { flex: 1 },
  entryCard: {
    backgroundColor: colors.canvas,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  rowMeta: { fontSize: 11.5, color: colors.muted },
  baleTitle: { fontSize: 13.5, fontWeight: "800", color: colors.ink },
  totalRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.primaryTint,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
  },
  totalLabel: { fontSize: 12, fontWeight: "700", color: colors.muted },
  totalValue: { fontSize: 13, fontWeight: "800", color: colors.primaryDark },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radii.pill,
    paddingVertical: 4,
    paddingHorizontal: spacing.sm + 2,
  },
  statusActive: { backgroundColor: colors.successSoft },
  statusCancelled: { backgroundColor: colors.warningSoft },
  statusText: { fontSize: 10.5, fontWeight: "800" },
  statusTextActive: { color: colors.success },
  statusTextCancelled: { color: colors.warning },
});
