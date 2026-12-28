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
import { CheckCircle2, ClipboardCheck, Plus, Search, Trash2 } from "lucide-react-native";

import { ErrorBanner, FieldLabel, TextField } from "../../components/Form";
import { PrimaryButton } from "../../components/Buttons";
import { ScreenHeader } from "../../components/ScreenHeader";
import { SectionHeader } from "../../components/SectionHeader";
import { SelectField, type SelectOption } from "../../components/SelectSheet";
import { colors, radii, shadow, spacing } from "../../constants/theme";
import { useToast } from "../../context/ToastContext";
import { data } from "../../services/data";
import type { Grn, GrnBaleInput, GrnBaleOption, GrnConfig } from "../../types";
import { errorMessage } from "../../utils/format";

type DraftShade = { quantity: string };
type DraftBale = {
  key: string;
  baleNo: string;
  option: GrnBaleOption;
  itemId: string;
  itemName: string;
  itemCode: string;
  unit: string;
  shades: DraftShade[];
};

function formatQuantity(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function isValidQuantity(raw: string): boolean {
  return /^\d+(\.\d{1,4})?$/.test(raw.trim()) && Number(raw) > 0;
}

export function ManagerGrnScreen({ onBack }: { onBack: () => void }) {
  const { showToast } = useToast();
  const [config, setConfig] = useState<GrnConfig | null>(null);
  const [recent, setRecent] = useState<Grn[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [baleNo, setBaleNo] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [options, setOptions] = useState<GrnBaleOption[]>([]);
  const [selectedLr, setSelectedLr] = useState<string | null>(null);

  const [itemId, setItemId] = useState<string | null>(null);
  const [unit, setUnit] = useState<string | null>(null);
  const [shades, setShades] = useState<DraftShade[]>([{ quantity: "" }]);

  const [draftBales, setDraftBales] = useState<DraftBale[]>([]);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const load = useCallback(async (refresh = false) => {
    if (refresh) setRefreshing(true);
    else setLoading(true);
    setLoadError(null);
    try {
      const [configResult, grnsResult] = await Promise.all([
        data.grnConfig(),
        data.grns(10),
      ]);
      setConfig(configResult);
      setRecent(grnsResult);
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

  const selectedItem = config?.items.find((item) => item.id === itemId) ?? null;

  const selectedOption = useMemo(
    () => options.find((option) => option.lrNo === selectedLr) ?? null,
    [options, selectedLr]
  );

  const unitOptions: SelectOption[] = selectedItem
    ? [selectedItem.unitOfMeasure, selectedItem.alternateUnit]
        .filter((value): value is string => Boolean(value))
        .map((value) => ({ value, label: value }))
    : [];

  const lrOptions: SelectOption[] = options.map((option) => ({
    value: option.lrNo,
    label: option.lrNo,
    hint: option.transportName,
  }));

  const itemOptions: SelectOption[] = (config?.items ?? []).map((item) => ({
    value: item.id,
    label: item.name,
    hint: item.itemCode,
  }));

  const shadeTotal = shades.reduce(
    (sum, shade) => sum + (isValidQuantity(shade.quantity) ? Number(shade.quantity) : 0),
    0
  );

  const totalsByUnit = useMemo(() => {
    const totals = new Map<string, number>();
    for (const bale of draftBales) {
      for (const shade of bale.shades) {
        if (isValidQuantity(shade.quantity)) {
          totals.set(bale.unit, (totals.get(bale.unit) ?? 0) + Number(shade.quantity));
        }
      }
    }
    return [...totals.entries()];
  }, [draftBales]);

  async function handleLookup() {
    setSaveError(null);
    setLookupError(null);
    setOptions([]);
    setSelectedLr(null);
    if (!/^\d{1,6}$/.test(baleNo.trim())) {
      setLookupError("Enter a 1 to 6 digit Bale No.");
      return;
    }
    setLookupLoading(true);
    try {
      const found = await data.grnBaleOptions(baleNo.trim());
      if (found.length === 0) {
        setLookupError("Bale not found in Transport Sheet");
        return;
      }
      setOptions(found);
      if (found.length === 1) setSelectedLr(found[0].lrNo);
    } catch (error) {
      setLookupError(errorMessage(error));
    } finally {
      setLookupLoading(false);
    }
  }

  function resetBaleDraft() {
    setBaleNo("");
    setOptions([]);
    setSelectedLr(null);
    setLookupError(null);
    setItemId(null);
    setUnit(null);
    setShades([{ quantity: "" }]);
  }

  function handleAddBale() {
    setSaveError(null);
    if (!/^\d{1,6}$/.test(baleNo.trim())) {
      setSaveError("Enter a valid Bale No.");
      return;
    }
    if (!selectedOption) {
      setSaveError("Find the bale and choose its LR No.");
      return;
    }
    if (!selectedItem || !unit) {
      setSaveError("Select an item and a unit.");
      return;
    }
    if (shades.some((shade) => !isValidQuantity(shade.quantity))) {
      setSaveError("Enter a positive quantity (up to 4 decimals) for every shade row.");
      return;
    }
    const key = `${selectedOption.lrNo}:${baleNo.trim()}`;
    if (draftBales.some((bale) => `${bale.option.lrNo}:${bale.baleNo}` === key)) {
      setSaveError("This bale is already added to the GRN.");
      return;
    }
    setDraftBales((current) => [
      ...current,
      {
        key,
        baleNo: baleNo.trim(),
        option: selectedOption,
        itemId: selectedItem.id,
        itemName: selectedItem.name,
        itemCode: selectedItem.itemCode,
        unit,
        shades,
      },
    ]);
    resetBaleDraft();
  }

  async function handleSaveGrn() {
    setSaveError(null);
    if (config?.expired) {
      setSaveError("GRN numbering has expired. Ask your admin to update the financial year.");
      return;
    }
    if (draftBales.length === 0) {
      setSaveError("Add at least one bale before saving.");
      return;
    }
    const payload: GrnBaleInput[] = draftBales.map((bale) => ({
      lrNo: bale.option.lrNo,
      baleNo: bale.baleNo,
      itemId: bale.itemId,
      unit: bale.unit,
      shades: bale.shades.map((shade) => ({ quantity: Number(shade.quantity) })),
    }));
    setSaving(true);
    try {
      const created = await data.createGrn(payload);
      showToast(`GRN ${created.grnNo} saved.`, "success");
      setDraftBales([]);
      resetBaleDraft();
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
        <ScreenHeader title="GRN" subtitle="Goods Receipt Note" onBack={onBack} />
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
        <ScreenHeader title="GRN" subtitle="Goods Receipt Note" onBack={onBack} />

        {loadError ? <ErrorBanner message={loadError} /> : null}

        <View style={styles.card}>
          <SectionHeader title="New GRN" />

          <View style={styles.metaRow}>
            <View style={styles.metaItem}>
              <FieldLabel label="GRN No." hint="Automatic" />
              <View style={styles.readOnlyPill}>
                <Text style={styles.readOnlyText}>{config?.grnNo || "—"}</Text>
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
            <ErrorBanner message={`GRN numbering for ${config.financialYear} is valid until ${config.validUntilMonth}. Ask your admin to update it.`} />
          ) : null}

          <View style={styles.divider} />

          <TextField
            label="Bale No."
            required
            hint="Must exist in a Transport Sheet"
            placeholder="Enter bale number"
            keyboardType="number-pad"
            maxLength={6}
            value={baleNo}
            onChangeText={(value) => {
              setBaleNo(value.replace(/\D/g, "").slice(0, 6));
              setLookupError(null);
              setOptions([]);
              setSelectedLr(null);
            }}
          />

          <PrimaryButton
            label="Find bale"
            variant="soft"
            compact
            icon={<Search size={16} color={colors.primaryDark} />}
            loading={lookupLoading}
            onPress={() => void handleLookup()}
          />

          {lookupError ? <ErrorBanner message={lookupError} /> : null}
          {lookupError === "Bale not found in Transport Sheet" ? (
            <Text style={styles.hint}>Ask the manager to add this bale to a Transport Sheet first.</Text>
          ) : null}

          {options.length > 1 ? (
            <SelectField
              label="Select LR No."
              required
              placeholder="Choose the correct LR No."
              value={selectedLr}
              options={lrOptions}
              onChange={(value) => {
                setSelectedLr(value);
                setSaveError(null);
              }}
              emptyText="Choose which LR No. this bale belongs to."
            />
          ) : null}

          {selectedOption ? (
            <View style={styles.draftCard}>
              <Text style={styles.baleMeta}>
                LR No. {selectedOption.lrNo} · {selectedOption.transportName}
              </Text>
            </View>
          ) : null}

          <SelectField
            label="Item"
            required
            placeholder="Choose item"
            value={itemId}
            options={itemOptions}
            onChange={(value) => {
              const chosen = config?.items.find((item) => item.id === value);
              setItemId(value);
              setUnit(chosen?.unitOfMeasure ?? null);
              setSaveError(null);
            }}
            emptyText="No active GRN items. Ask your admin to add items."
          />

          <SelectField
            label="Unit"
            required
            placeholder="Choose unit"
            value={unit}
            options={unitOptions}
            onChange={(value) => {
              setUnit(value);
              setSaveError(null);
            }}
            emptyText="Select an item first."
          />

          <View style={styles.divider} />
          <FieldLabel label="Shade rows" hint="Shade No. and Item Code fill automatically" />

          {shades.map((shade, index) => (
            <View key={index} style={styles.shadeRow}>
              <View style={styles.shadeBadge}>
                <Text style={styles.shadeNo}>{String(index + 1).padStart(3, "0")}</Text>
              </View>
              <View style={styles.shadeCode}>
                <Text style={styles.shadeCodeText} numberOfLines={1}>
                  {selectedItem?.itemCode || "—"}
                </Text>
              </View>
              <TextInput
                style={styles.shadeQuantityInput}
                placeholder="Quantity"
                placeholderTextColor={colors.faint}
                keyboardType="decimal-pad"
                value={shade.quantity}
                onChangeText={(value) => {
                  const cleaned = value.replace(/[^0-9.]/g, "");
                  setShades((current) =>
                    current.map((row, idx) => (idx === index ? { quantity: cleaned } : row))
                  );
                  setSaveError(null);
                }}
              />
              {shades.length > 1 ? (
                <Pressable
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove shade ${index + 1}`}
                  onPress={() => setShades((current) => current.filter((_, idx) => idx !== index))}
                >
                  <Trash2 size={16} color={colors.danger} />
                </Pressable>
              ) : null}
            </View>
          ))}

          <PrimaryButton
            label="Add shade row"
            variant="soft"
            compact
            icon={<Plus size={16} color={colors.primaryDark} />}
            onPress={() => setShades((current) => [...current, { quantity: "" }])}
          />

          <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>Total quantity</Text>
            <Text style={styles.totalValue}>
              {formatQuantity(shadeTotal)}{unit ? ` ${unit}` : ""}
            </Text>
          </View>

          <PrimaryButton
            label="Add bale to GRN"
            variant="outline"
            compact
            icon={<Plus size={16} color={colors.primaryDark} />}
            onPress={handleAddBale}
          />

          {saveError ? <ErrorBanner message={saveError} /> : null}

          {draftBales.length > 0 ? (
            <PrimaryButton
              label={`Save GRN (${draftBales.length} bale${draftBales.length > 1 ? "s" : ""})`}
              icon={<ClipboardCheck size={17} color={colors.white} />}
              loading={saving}
              onPress={() => void handleSaveGrn()}
            />
          ) : null}
        </View>

        {draftBales.length > 0 ? (
          <View style={styles.card}>
            <SectionHeader title="Bales in this GRN" actionLabel={`${draftBales.length} bale(s)`} />
            {draftBales.map((bale, index) => (
              <View key={bale.key} style={styles.entryCard}>
                <View style={styles.draftHeader}>
                  <View style={styles.slBadge}>
                    <Text style={styles.slText}>BALE {index + 1}</Text>
                  </View>
                  <Pressable
                    hitSlop={8}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove bale ${bale.baleNo}`}
                    onPress={() =>
                      setDraftBales((current) => current.filter((item) => item.key !== bale.key))
                    }
                  >
                    <Trash2 size={16} color={colors.danger} />
                  </Pressable>
                </View>
                <Text style={styles.baleTitle}>
                  {bale.baleNo} · LR {bale.option.lrNo}
                </Text>
                <Text style={styles.baleMeta}>
                  {bale.option.transportName} · {bale.itemName} ({bale.itemCode}) · {bale.unit}
                </Text>
                {bale.shades.map((shade, shadeIndex) => (
                  <View key={shadeIndex} style={styles.shadeSummaryRow}>
                    <Text style={styles.shadeSummaryText}>
                      {String(shadeIndex + 1).padStart(3, "0")} | {bale.itemCode} | {shade.quantity}
                    </Text>
                  </View>
                ))}
                <Text style={styles.baleTotal}>
                  Total: {formatQuantity(bale.shades.reduce((sum, shade) => sum + Number(shade.quantity), 0))} {bale.unit}
                </Text>
              </View>
            ))}
            <View style={styles.totalRow}>
              <Text style={styles.totalLabel}>Totals by unit</Text>
              <Text style={styles.totalValue}>
                {totalsByUnit.map(([u, q]) => `${formatQuantity(q)} ${u}`).join(" · ")}
              </Text>
            </View>
          </View>
        ) : null}

        <View style={styles.card}>
          <SectionHeader title="Recent GRNs" actionLabel={`${recent.length} GRN(s)`} />
          {recent.length === 0 ? (
            <Text style={styles.hint}>No GRNs saved yet.</Text>
          ) : (
            recent.map((grn) => (
              <View key={grn.id} style={styles.entryCard}>
                <View style={styles.draftHeader}>
                  <Text style={styles.baleTitle}>{grn.grnNo}</Text>
                  <View style={[styles.statusPill, grn.status === "active" ? styles.statusActive : styles.statusCancelled]}>
                    <CheckCircle2 size={12} color={grn.status === "active" ? colors.success : colors.warning} />
                    <Text style={[styles.statusText, grn.status === "active" ? styles.statusTextActive : styles.statusTextCancelled]}>
                      {grn.status === "active" ? "Active" : "Cancelled"}
                    </Text>
                  </View>
                </View>
                <Text style={styles.baleMeta}>
                  {grn.grnDate} · {grn.baleCount} bale{grn.baleCount > 1 ? "s" : ""}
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
  draftCard: {
    backgroundColor: colors.primaryTint,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: spacing.md,
    gap: spacing.sm,
  },
  draftHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  slBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radii.pill,
    paddingVertical: 4,
    paddingHorizontal: spacing.md,
  },
  slText: { fontSize: 11, fontWeight: "800", color: colors.primaryDark, letterSpacing: 0.4 },
  shadeRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
  shadeBadge: {
    backgroundColor: colors.primarySoft,
    borderRadius: radii.sm,
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
    minWidth: 46,
    alignItems: "center",
  },
  shadeNo: { fontSize: 11.5, fontWeight: "800", color: colors.primaryDark },
  shadeCode: {
    minWidth: 66,
    paddingVertical: 8,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.sm,
    backgroundColor: colors.canvas,
    alignItems: "center",
  },
  shadeCodeText: { fontSize: 11.5, fontWeight: "700", color: colors.body },
  shadeQuantityInput: {
    flex: 1,
    minHeight: 40,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.sm,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    color: colors.ink,
    fontSize: 13,
    fontWeight: "700",
  },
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
  entryCard: {
    backgroundColor: colors.canvas,
    borderRadius: radii.md,
    padding: spacing.md,
    gap: spacing.xs,
  },
  baleTitle: { fontSize: 13.5, fontWeight: "800", color: colors.ink },
  baleMeta: { fontSize: 11.5, color: colors.muted },
  shadeSummaryRow: { paddingVertical: 2 },
  shadeSummaryText: { fontSize: 11.5, fontWeight: "700", color: colors.body },
  baleTotal: { fontSize: 11.5, fontWeight: "800", color: colors.primaryDark, marginTop: 4 },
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
