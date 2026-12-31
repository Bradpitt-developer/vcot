import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  CheckCircle2,
  ClipboardList,
  Lock,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react-native";

import { Avatar } from "../../components/Avatar";
import { PrimaryButton } from "../../components/Buttons";
import { ErrorBanner, TextField } from "../../components/Form";
import { ScreenHeader } from "../../components/ScreenHeader";
import { colors, radii, spacing } from "../../constants/theme";
import { useToast } from "../../context/ToastContext";
import type { AdminStackParamList } from "../../navigation/types";
import { data } from "../../services/data";
import {
  clearMainAdminPassword,
  loadMainAdminPassword,
  saveMainAdminPassword,
} from "../../services/mainAdmin";
import type { AdminProductionLot } from "../../types";
import { confirmAction } from "../../utils/confirm";
import { errorMessage, formatDate } from "../../utils/format";

type Props = NativeStackScreenProps<AdminStackParamList, "ManageLots">;
type LotStatusFilter = "all" | "active" | "completed";

const PAGE_SIZE = 25;

export function AdminManageLotsScreen({ navigation }: Props) {
  const { showToast } = useToast();
  const [mainPassword, setMainPassword] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [loading, setLoading] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [lots, setLots] = useState<AdminProductionLot[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<LotStatusFilter>("all");
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingLotNoId, setSavingLotNoId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [lotNoDrafts, setLotNoDrafts] = useState<Record<string, string>>({});
  const loadedOffsetRef = useRef(0);
  const requestSeqRef = useRef(0);
  const skipAutoLoadRef = useRef(true);

  async function loadLots(options?: {
    status?: LotStatusFilter;
    searchText?: string;
    currentPassword?: string;
  }): Promise<boolean> {
    const searchText = options?.searchText ?? search;
    const nextStatus = options?.status ?? status;
    const password = options?.currentPassword ?? mainPassword.trim();
    if (!password) return false;

    const sequence = ++requestSeqRef.current;
    setLoading(true);
    setSaveError(null);
    setHasMore(false);

    try {
      const result = await data.adminLots(password, {
        status: nextStatus,
        search: searchText,
        limit: PAGE_SIZE,
        offset: 0,
      });
      if (sequence !== requestSeqRef.current) return false;
      setLots(result.lots);
      loadedOffsetRef.current = result.lots.length;
      setDrafts(
        Object.fromEntries(
          result.lots.map((lot) => [lot.id, String(lot.quantity)]),
        ),
      );
      setLotNoDrafts(
        Object.fromEntries(result.lots.map((lot) => [lot.id, lot.lotNo])),
      );
      setHasMore(result.hasMore);
      return true;
    } catch (loadError) {
      if (sequence === requestSeqRef.current) {
        setUnlockError(errorMessage(loadError));
        setLots([]);
        setDrafts({});
      }
      return false;
    } finally {
      if (sequence === requestSeqRef.current) setLoading(false);
    }
  }

  async function loadMoreLots() {
    if (!unlocked || !hasMore || loadingMore) return;
    const password = mainPassword.trim();
    if (!password) return;

    const sequence = requestSeqRef.current;
    setLoadingMore(true);
    try {
      const result = await data.adminLots(password, {
        status,
        search,
        limit: PAGE_SIZE,
        offset: loadedOffsetRef.current,
      });
      if (sequence !== requestSeqRef.current) return;
      setLots((current) => [...current, ...result.lots]);
      loadedOffsetRef.current += result.lots.length;
      setDrafts((current) => ({
        ...current,
        ...Object.fromEntries(
          result.lots.map((lot) => [lot.id, String(lot.quantity)]),
        ),
      }));
      setLotNoDrafts((current) => ({
        ...current,
        ...Object.fromEntries(result.lots.map((lot) => [lot.id, lot.lotNo])),
      }));
      setHasMore(result.hasMore);
    } catch (moreError) {
      if (sequence === requestSeqRef.current) setSaveError(errorMessage(moreError));
    } finally {
      if (sequence === requestSeqRef.current) setLoadingMore(false);
    }
  }

  useEffect(() => {
    if (!unlocked) return;
    if (skipAutoLoadRef.current) {
      skipAutoLoadRef.current = false;
      return;
    }
    const timeout = setTimeout(() => {
      void loadLots({ status, searchText: search });
    }, 250);
    return () => clearTimeout(timeout);
  }, [search, status, unlocked]);

  async function unlockLots() {
    if (!mainPassword.trim()) {
      setUnlockError("Enter the main admin password.");
      return;
    }
    setUnlockError(null);
    const ok = await loadLots({
      status: "all",
      searchText: "",
      currentPassword: mainPassword.trim(),
    });
    const password = mainPassword.trim();
    if (ok) {
      await saveMainAdminPassword(password);
      skipAutoLoadRef.current = true;
      setUnlocked(true);
    } else {
      await clearMainAdminPassword();
    }
  }

  useEffect(() => {
    let mounted = true;
    void (async () => {
      const saved = await loadMainAdminPassword();
      if (!mounted) return;
      if (!saved) {
        setRestoring(false);
        return;
      }
      setMainPassword(saved);
      const ok = await loadLots({
        status: "all",
        searchText: "",
        currentPassword: saved,
      });
      if (!mounted) return;
      if (ok) {
        skipAutoLoadRef.current = true;
        setUnlocked(true);
      } else {
        await clearMainAdminPassword();
      }
      if (mounted) setRestoring(false);
    })();
    return () => {
      mounted = false;
    };
  }, []);

  async function forgetMainAccess() {
    await clearMainAdminPassword();
    setMainPassword("");
    setUnlocked(false);
    setLots([]);
    setDrafts({});
    setLotNoDrafts({});
    setHasMore(false);
    setUnlockError(null);
  }

  async function saveQuantity(lot: AdminProductionLot) {
    const raw = drafts[lot.id];
    const quantity = Number(raw);
    if (
      raw === undefined ||
      raw === "" ||
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity > 1_000_000
    ) {
      setSaveError("Enter a whole quantity from 1 to 1,000,000.");
      return;
    }

    setSavingId(lot.id);
    setSaveError(null);
    try {
      const updated = await data.updateAdminLot(
        lot.id,
        { quantity },
        mainPassword.trim(),
      );
      setLots((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setDrafts((current) => ({
        ...current,
        [lot.id]: String(updated.quantity),
      }));
      showToast(
        `Lot ${updated.lotNo} updated from ${lot.quantity} to ${updated.quantity} pcs.`,
        "success",
      );
    } catch (saveFailure) {
      setSaveError(errorMessage(saveFailure));
    } finally {
      setSavingId(null);
    }
  }

  async function saveLotNumber(lot: AdminProductionLot) {
    const raw = (lotNoDrafts[lot.id] ?? "").trim();
    if (raw.length < 1 || raw.length > 40 || !/^[aAbB]*\d+[aAbB]*$/.test(raw)) {
      setSaveError(
        "Lot number can contain only digits and the letters A or B before or after them.",
      );
      return;
    }
    if (/^\d{4,}$/.test(raw) && Number(raw) % 1000 === 0) {
      setSaveError(
        `Lot number ${raw} is reserved for a dump lot and cannot be used.`,
      );
      return;
    }

    setSavingLotNoId(lot.id);
    setSaveError(null);
    try {
      const updated = await data.updateAdminLot(
        lot.id,
        { lotNo: raw },
        mainPassword.trim(),
      );
      setLots((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setLotNoDrafts((current) => ({ ...current, [lot.id]: updated.lotNo }));
      showToast(`Lot number changed to ${updated.lotNo}.`, "success");
    } catch (saveFailure) {
      setSaveError(errorMessage(saveFailure));
    } finally {
      setSavingLotNoId(null);
    }
  }

  async function deleteLot(lot: AdminProductionLot) {
    if (lot.status !== "active" || lot.isDumpLot) return;
    const confirmed = await confirmAction({
      title: `Delete lot ${lot.lotNo}?`,
      message: `This uncompleted lot will be permanently deleted, and its ${lot.entryCount} saved production record${
        lot.entryCount === 1 ? "" : "s"
      } will also be removed. Completed lots cannot be deleted.`,
      confirmLabel: "Delete lot",
      destructive: true,
    });
    if (!confirmed) return;

    setDeletingId(lot.id);
    setSaveError(null);
    try {
      const result = await data.deleteAdminLot(lot.id, mainPassword.trim());
      setLots((current) => current.filter((item) => item.id !== lot.id));
      loadedOffsetRef.current = Math.max(0, loadedOffsetRef.current - 1);
      setDrafts((current) => {
        const next = { ...current };
        delete next[lot.id];
        return next;
      });
      setLotNoDrafts((current) => {
        const next = { ...current };
        delete next[lot.id];
        return next;
      });
      showToast(`Lot ${result.deletedLotNumber} deleted.`, "success");
    } catch (deleteFailure) {
      setSaveError(errorMessage(deleteFailure));
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <ScreenHeader
        title="Manage Lots"
        subtitle={
          unlocked
            ? `${lots.length} lot${lots.length === 1 ? "" : "s"} loaded`
            : "Main admin access required"
        }
        onBack={() => navigation.goBack()}
        right={
          unlocked ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Forget saved main admin access"
              onPress={() => void forgetMainAccess()}
              style={({ pressed }) => [
                styles.forgetButton,
                { opacity: pressed ? 0.65 : 1 },
              ]}
            >
              <Lock size={14} color={colors.muted} strokeWidth={2.2} />
              <Text style={styles.forgetButtonText}>Lock</Text>
            </Pressable>
          ) : undefined
        }
      />
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 8 : 0}
      >
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={Platform.OS === "ios"}
          showsVerticalScrollIndicator={false}
          scrollEventThrottle={200}
          onScroll={({ nativeEvent }) => {
            const { contentOffset, contentSize, layoutMeasurement } = nativeEvent;
            if (
              contentOffset.y + layoutMeasurement.height >=
              contentSize.height - 120
            ) {
              void loadMoreLots();
            }
          }}
        >
          {restoring ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={colors.primary} />
              <Text style={styles.loadingText}>Restoring main admin access…</Text>
            </View>
          ) : !unlocked ? (
            <>
              <View style={styles.lockCard}>
                <View style={styles.lockIconWrap}>
                  <Lock size={28} color={colors.admin} strokeWidth={2.1} />
                </View>
                <Text style={styles.lockTitle}>Main admin access</Text>
                <Text style={styles.lockHint}>
                  Enter the main admin password to view and correct lots.
                </Text>
              </View>

              <TextField
                label="Main admin password"
                required
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                value={mainPassword}
                onChangeText={(value) => {
                  setMainPassword(value);
                  setUnlockError(null);
                }}
                onSubmitEditing={() => void unlockLots()}
                returnKeyType="done"
                placeholder="Enter main admin password"
              />

              <ErrorBanner message={unlockError} />

              <PrimaryButton
                label="Unlock lot management"
                onPress={() => void unlockLots()}
                loading={loading}
                disabled={!mainPassword.trim()}
                icon={<ShieldCheck size={17} color={colors.white} strokeWidth={2.3} />}
              />

              <Text style={styles.securityNote}>
                This password is remembered on this device until you log out or tap Lock.
              </Text>
            </>
          ) : (
            <>
              <View style={styles.searchWrap}>
                <Search size={17} color={colors.muted} strokeWidth={2.2} />
                <TextInput
                  value={search}
                  onChangeText={setSearch}
                  placeholder="Search lot number or manager"
                  placeholderTextColor={colors.faint}
                  autoCapitalize="none"
                  autoCorrect={false}
                  returnKeyType="search"
                  style={styles.searchInput}
                />
                {search ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Clear lot search"
                    hitSlop={8}
                    onPress={() => setSearch("")}
                  >
                    <X size={16} color={colors.muted} />
                  </Pressable>
                ) : null}
              </View>

              <View style={styles.statusRow}>
                {(["all", "active", "completed"] as LotStatusFilter[]).map(
                  (item) => {
                    const selected = status === item;
                    return (
                      <Pressable
                        key={item}
                        accessibilityRole="button"
                        accessibilityState={{ selected }}
                        onPress={() => setStatus(item)}
                        style={({ pressed }) => [
                          styles.statusChip,
                          selected && styles.statusChipSelected,
                          { opacity: pressed ? 0.75 : 1 },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusChipText,
                            selected && styles.statusChipTextSelected,
                          ]}
                        >
                          {item === "all"
                            ? "All"
                            : item === "active"
                              ? "Active"
                              : "Completed"}
                        </Text>
                      </Pressable>
                    );
                  },
                )}
              </View>

              <View style={styles.summaryRow}>
                <Text style={styles.summaryTitle}>
                  {lots.length} lot{lots.length === 1 ? "" : "s"} loaded
                </Text>
                <Text style={styles.summaryHint}>Loading 25 at a time</Text>
              </View>

              <ErrorBanner message={saveError} />

              {loading && lots.length === 0 ? (
                <View style={styles.loadingRow}>
                  <ActivityIndicator color={colors.primary} />
                  <Text style={styles.loadingText}>Loading lots…</Text>
                </View>
              ) : lots.length > 0 ? (
                <View style={styles.lotList}>
                  {lots.map((lot) => {
                    const draft = drafts[lot.id] ?? String(lot.quantity);
                    const saving = savingId === lot.id;

                    return (
                      <View key={lot.id} style={styles.lotCard}>
                        <View style={styles.lotTop}>
                          <Avatar
                            name={lot.managerName}
                            department={lot.managerDepartment}
                            size={40}
                          />
                          <View style={styles.lotTextWrap}>
                            <View style={styles.lotTitleRow}>
                              <Text style={styles.lotNumber}>Lot {lot.lotNo}</Text>
                              <View
                                style={[
                                  styles.lotStatusBadge,
                                  lot.status === "completed" &&
                                    styles.completedBadge,
                                ]}
                              >
                                {lot.status === "completed" ? (
                                  <CheckCircle2
                                    size={11}
                                    color={colors.success}
                                    strokeWidth={2.3}
                                  />
                                ) : (
                                  <Lock
                                    size={11}
                                    color={colors.muted}
                                    strokeWidth={2.3}
                                  />
                                )}
                                <Text style={styles.lotStatusBadgeText}>
                                  {lot.status === "completed"
                                    ? "Completed"
                                    : "Active"}
                                </Text>
                              </View>
                            </View>
                            <Text style={styles.lotManager} numberOfLines={1}>
                              @{lot.managerUsername} · {lot.managerName}
                            </Text>
                            <Text style={styles.lotMeta} numberOfLines={2}>
                              Created {formatDate(lot.createdAt)} · {lot.entryCount} record
                              {lot.entryCount === 1 ? "" : "s"} · Meter {lot.meter}
                            </Text>
                          </View>
                        </View>

                        <View style={styles.lotDetailsRow}>
                          <View style={styles.lotDetail}>
                            <Text style={styles.detailLabel}>Width</Text>
                            <Text style={styles.detailValue}>{lot.width}</Text>
                          </View>
                          <View style={styles.lotDetail}>
                            <Text style={styles.detailLabel}>Panel</Text>
                            <Text style={styles.detailValue}>{lot.panel}</Text>
                          </View>
                          <View style={styles.lotDetail}>
                            <Text style={styles.detailLabel}>Remarks</Text>
                            <Text style={styles.detailValue} numberOfLines={1}>
                              {lot.remarks || "—"}
                            </Text>
                          </View>
                        </View>

                        {lot.isDumpLot ? (
                          <Text style={styles.lotNoHint}>
                            Dump lot · reserved number, managed automatically from uncompleted folding.
                          </Text>
                        ) : (
                          <>
                        <View style={styles.lotNoEdit}>
                          <View style={styles.lotNoText}>
                            <Text style={styles.detailLabel}>Lot number</Text>
                            <Text style={styles.lotNoHint}>
                              Digits + A/B only (front or back)
                            </Text>
                          </View>
                          <TextInput
                            value={lotNoDrafts[lot.id] ?? lot.lotNo}
                            onChangeText={(value) =>
                              setLotNoDrafts((current) => ({
                                ...current,
                                [lot.id]: value,
                              }))
                            }
                            autoCapitalize="characters"
                            autoCorrect={false}
                            maxLength={40}
                            style={styles.lotNoInput}
                            accessibilityLabel={`Lot number for lot ${lot.lotNo}`}
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Save lot number for lot ${lot.lotNo}`}
                            disabled={savingLotNoId === lot.id}
                            onPress={() => void saveLotNumber(lot)}
                            style={({ pressed }) => [
                              styles.saveButton,
                              {
                                opacity:
                                  savingLotNoId === lot.id || pressed
                                    ? 0.75
                                    : 1,
                              },
                            ]}
                          >
                            {savingLotNoId === lot.id ? (
                              <ActivityIndicator color={colors.white} />
                            ) : (
                              <Text style={styles.saveButtonText}>Save</Text>
                            )}
                          </Pressable>
                        </View>

                        <View style={styles.quantityEdit}>
                          <View style={styles.quantityText}>
                            <Text style={styles.detailLabel}>Quantity (pcs)</Text>
                          </View>
                          <TextInput
                            value={draft}
                            onChangeText={(value) =>
                              setDrafts((current) => ({
                                ...current,
                                [lot.id]: value.replace(/[^0-9]/g, ""),
                              }))
                            }
                            keyboardType="number-pad"
                            inputMode="numeric"
                            maxLength={7}
                            selectTextOnFocus
                            style={styles.quantityInput}
                            accessibilityLabel={`Quantity for lot ${lot.lotNo}`}
                          />
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={`Save quantity for lot ${lot.lotNo}`}
                            disabled={saving}
                            onPress={() => void saveQuantity(lot)}
                            style={({ pressed }) => [
                              styles.saveButton,
                              { opacity: saving || pressed ? 0.75 : 1 },
                            ]}
                          >
                            {saving ? (
                              <ActivityIndicator color={colors.white} />
                            ) : (
                              <Text style={styles.saveButtonText}>Save</Text>
                            )}
                          </Pressable>
                          {lot.status === "active" ? (
                            <Pressable
                              accessibilityRole="button"
                              accessibilityLabel={`Delete uncompleted lot ${lot.lotNo}`}
                              disabled={Boolean(deletingId)}
                              onPress={() => void deleteLot(lot)}
                              style={({ pressed }) => [
                                styles.deleteLotButton,
                                {
                                  opacity:
                                    deletingId === lot.id || deletingId
                                      ? 0.35
                                      : pressed
                                        ? 0.65
                                        : 1,
                                },
                              ]}
                            >
                              {deletingId === lot.id ? (
                                <ActivityIndicator color={colors.danger} />
                              ) : (
                                <Trash2
                                  size={19}
                                  color={colors.danger}
                                  strokeWidth={2.2}
                                />
                              )}
                            </Pressable>
                          ) : null}
                        </View>
                          </>
                        )}
                      </View>
                    );
                  })}
                </View>
              ) : (
                <View style={styles.emptyState}>
                  <ClipboardList size={34} color={colors.muted} strokeWidth={1.7} />
                  <Text style={styles.emptyTitle}>No matching lots</Text>
                  <Text style={styles.emptyMessage}>
                    No lot has matched “{search || "this filter"}”.
                  </Text>
                </View>
              )}

              {lots.length > 0 ? (
                <View style={styles.moreRow}>
                  {loadingMore ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : null}
                  <Text style={styles.moreText}>
                    {loadingMore
                      ? "Loading more lots…"
                      : hasMore
                        ? "Scroll for more lots"
                        : "All matching lots loaded"}
                  </Text>
                  {!loadingMore && hasMore ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Load more lots"
                      onPress={() => void loadMoreLots()}
                      style={styles.moreButton}
                    >
                      <Text style={styles.moreButtonText}>Load more</Text>
                    </Pressable>
                  ) : null}
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  flex: { flex: 1 },
  content: { padding: spacing.xl, gap: spacing.md, paddingBottom: spacing.xxl },
  lockCard: {
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    paddingVertical: spacing.xxl,
    paddingHorizontal: spacing.xl,
  },
  lockIconWrap: {
    width: 58,
    height: 58,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.adminSoft,
  },
  lockTitle: { color: colors.ink, fontSize: 15, fontWeight: "800" },
  lockHint: {
    color: colors.muted,
    fontSize: 11,
    lineHeight: 16,
    textAlign: "center",
  },
  securityNote: {
    color: colors.faint,
    fontSize: 10,
    lineHeight: 15,
    textAlign: "center",
  },
  forgetButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  forgetButtonText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: colors.muted,
  },
  searchWrap: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: spacing.md,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: colors.ink, paddingVertical: 0 },
  statusRow: { flexDirection: "row", gap: spacing.sm },
  statusChip: {
    flex: 1,
    minHeight: 38,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  statusChipSelected: { backgroundColor: colors.admin, borderColor: colors.admin },
  statusChipText: { fontSize: 11.5, fontWeight: "700", color: colors.muted },
  statusChipTextSelected: { color: colors.white },
  summaryRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  summaryTitle: { fontSize: 11.5, fontWeight: "800", color: colors.ink },
  summaryHint: { fontSize: 10, color: colors.faint },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
  },
  loadingText: { fontSize: 11, color: colors.muted },
  lotList: { gap: spacing.sm },
  lotCard: {
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    backgroundColor: colors.surface,
    padding: spacing.md,
    gap: spacing.md,
  },
  lotTop: { flexDirection: "row", alignItems: "flex-start", gap: spacing.md },
  lotTextWrap: { flex: 1, gap: 2 },
  lotTitleRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm, flexWrap: "wrap" },
  lotNumber: { fontSize: 14, fontWeight: "800", color: colors.ink },
  lotStatusBadge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: radii.pill, backgroundColor: colors.lineSoft },
  completedBadge: { backgroundColor: colors.successSoft },
  lotStatusBadgeText: { fontSize: 9.5, fontWeight: "800", color: colors.muted },
  lotManager: { fontSize: 11, color: colors.muted },
  lotMeta: { fontSize: 10, lineHeight: 14, color: colors.faint },
  lotDetailsRow: { flexDirection: "row", gap: spacing.md },
  lotDetail: { flex: 1, gap: 2 },
  detailLabel: { fontSize: 9.5, fontWeight: "700", color: colors.faint },
  detailValue: { fontSize: 12, fontWeight: "700", color: colors.ink },
  lotNoEdit: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.lineSoft },
  lotNoText: { flex: 1, gap: 2 },
  lotNoHint: { fontSize: 9, color: colors.faint, lineHeight: 12 },
  lotNoInput: {
    flex: 1,
    minHeight: 38,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.canvas,
    textAlign: "center",
    fontSize: 14,
    fontWeight: "800",
    color: colors.ink,
    paddingHorizontal: spacing.sm,
  },
  quantityEdit: { flexDirection: "row", alignItems: "center", gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: 1, borderTopColor: colors.lineSoft },
  quantityText: { flex: 1 },
  quantityInput: {
    minWidth: 76,
    minHeight: 38,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.canvas,
    textAlign: "center",
    fontSize: 15,
    fontWeight: "800",
    color: colors.ink,
    paddingHorizontal: spacing.sm,
  },
  saveButton: { minHeight: 38, borderRadius: radii.sm, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center", paddingHorizontal: spacing.md },
  saveButtonText: { color: colors.white, fontSize: 11.5, fontWeight: "800" },
  deleteLotButton: { width: 38, height: 38, borderRadius: radii.sm, backgroundColor: colors.dangerSoft, alignItems: "center", justifyContent: "center" },
  emptyState: { alignItems: "center", justifyContent: "center", gap: spacing.sm, paddingVertical: spacing.xxl },
  emptyTitle: { fontSize: 14, fontWeight: "800", color: colors.ink },
  emptyMessage: { fontSize: 11, color: colors.muted, textAlign: "center" },
  moreRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: spacing.sm, paddingVertical: spacing.md },
  moreText: { fontSize: 10.5, color: colors.faint },
  moreButton: { paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: colors.primarySoft },
  moreButtonText: { fontSize: 10.5, color: colors.primaryDark, fontWeight: "800" },
});
