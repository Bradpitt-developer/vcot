import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import {
  CheckCircle2,
  Lock,
  Plus,
  ShieldCheck,
  Trash2,
  UsersRound,
  X,
} from "lucide-react-native";

import { Avatar } from "../../components/Avatar";
import { PrimaryButton } from "../../components/Buttons";
import { ErrorBanner, TextField } from "../../components/Form";
import { ScreenHeader } from "../../components/ScreenHeader";
import { colors, radii, spacing } from "../../constants/theme";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import type { AdminStackParamList } from "../../navigation/types";
import { data } from "../../services/data";
import {
  clearMainAdminPassword,
  loadMainAdminPassword,
  saveMainAdminPassword,
} from "../../services/mainAdmin";
import type { AdminAccount } from "../../types";
import { confirmAction } from "../../utils/confirm";
import { errorMessage, formatDate } from "../../utils/format";

type Props = NativeStackScreenProps<AdminStackParamList, "ManageAdmins">;
const PAGE_SIZE = 100;

export function AdminManageAdminsScreen({ navigation }: Props) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [mainPassword, setMainPassword] = useState("");
  const [admins, setAdmins] = useState<AdminAccount[] | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  async function unlockAdmins() {
    if (!mainPassword.trim()) {
      setUnlockError("Enter the main admin password.");
      return;
    }
    const password = mainPassword.trim();
    setUnlocking(true);
    setUnlockError(null);
    try {
      const result = await data.admins(password, { limit: PAGE_SIZE });
      setAdmins(result.admins);
      await saveMainAdminPassword(password);
    } catch (unlockFailure) {
      setUnlockError(errorMessage(unlockFailure));
      await clearMainAdminPassword();
    } finally {
      setUnlocking(false);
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
      setUnlocking(true);
      try {
        const result = await data.admins(saved, { limit: PAGE_SIZE });
        if (!mounted) return;
        setAdmins(result.admins);
      } catch {
        if (mounted) await clearMainAdminPassword();
      } finally {
        if (mounted) {
          setUnlocking(false);
          setRestoring(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  async function forgetMainAccess() {
    await clearMainAdminPassword();
    setMainPassword("");
    setAdmins(null);
    setUnlockError(null);
  }

  async function createAdmin() {
    const trimmedName = name.trim();
    const trimmedUsername = username.trim().toLowerCase();
    if (trimmedName.length < 2) {
      setCreateError("Enter the admin name.");
      return;
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(trimmedUsername)) {
      setCreateError(
        "Login ID must be 3-32 characters and can contain letters, numbers, dots, dashes and underscores.",
      );
      return;
    }
    if (password.length < 8) {
      setCreateError("Password must be at least 8 characters.");
      return;
    }

    setCreating(true);
    setCreateError(null);
    try {
      const admin = await data.createAdmin(
        { name: trimmedName, username: trimmedUsername, password },
        mainPassword.trim(),
      );
      setAdmins((current) => [...(current || []), admin]);
      setName("");
      setUsername("");
      setPassword("");
      setFormOpen(false);
      showToast(`${admin.name} can now log in as admin.`, "success");
    } catch (createFailure) {
      setCreateError(errorMessage(createFailure));
    } finally {
      setCreating(false);
    }
  }

  async function deleteAdmin(admin: AdminAccount) {
    if (admin.id === user?.id) {
      showToast("You cannot delete your own admin account.", "error");
      return;
    }
    if ((admins || []).length <= 1) {
      showToast("At least one admin account must remain.", "error");
      return;
    }
    const confirmed = await confirmAction({
      title: "Delete admin?",
      message: `${admin.name} will permanently lose admin access.`,
      confirmLabel: "Delete",
      destructive: true,
    });
    if (!confirmed) return;

    setBusyId(admin.id);
    try {
      await data.deleteAdmin(admin.id, mainPassword.trim());
      setAdmins((current) =>
        (current || []).filter((item) => item.id !== admin.id),
      );
      showToast(`${admin.name} deleted.`, "success");
    } catch (deleteFailure) {
      showToast(errorMessage(deleteFailure), "error");
    } finally {
      setBusyId(null);
    }
  }

  const unlocked = admins !== null;

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <ScreenHeader
        title="Manage Admins"
        subtitle={
          unlocked
            ? `${admins.length} admin${admins.length === 1 ? "" : "s"}`
            : "Main admin access required"
        }
        onBack={() => navigation.goBack()}
        right={
          admins !== null ? (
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
                  Enter the main admin password to view, add or delete
                  administrator accounts.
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
                onSubmitEditing={() => void unlockAdmins()}
                returnKeyType="done"
                placeholder="Enter main admin password"
              />
              <ErrorBanner message={unlockError} />
              <PrimaryButton
                label="Unlock admin management"
                onPress={() => void unlockAdmins()}
                loading={unlocking}
                disabled={!mainPassword.trim()}
                icon={<ShieldCheck size={17} color={colors.white} strokeWidth={2.3} />}
              />
              <Text style={styles.securityNote}>
                This password is remembered on this device until you log out or tap Lock.
              </Text>
            </>
          ) : (
            <>
              <View style={styles.summaryRow}>
                <View style={styles.summaryTextWrap}>
                  <Text style={styles.summaryTitle}>
                    {admins.length} admin{admins.length === 1 ? "" : "s"}
                  </Text>
                  <Text style={styles.summaryHint}>
                    Admins can manage managers, employees, operations and reports.
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={formOpen ? "Cancel adding admin" : "Add admin"}
                  onPress={() => {
                    setFormOpen((current) => !current);
                    setCreateError(null);
                  }}
                  style={({ pressed }) => [
                    styles.addButton,
                    { opacity: pressed ? 0.7 : 1 },
                  ]}
                >
                  {formOpen ? (
                    <X size={17} color={colors.primaryDark} strokeWidth={2.4} />
                  ) : (
                    <Plus size={17} color={colors.primaryDark} strokeWidth={2.4} />
                  )}
                </Pressable>
              </View>

              {formOpen ? (
                <View style={styles.createCard}>
                  <Text style={styles.createTitle}>Add admin</Text>
                  <TextField
                    label="Full name"
                    required
                    value={name}
                    onChangeText={setName}
                    placeholder="e.g. Rohan Kumar"
                    autoCapitalize="words"
                  />
                  <TextField
                    label="Login ID"
                    required
                    value={username}
                    onChangeText={(value) => setUsername(value.toLowerCase())}
                    placeholder="e.g. rohan.admin"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <TextField
                    label="Password"
                    required
                    secureTextEntry
                    value={password}
                    onChangeText={setPassword}
                    placeholder="At least 8 characters"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                  <ErrorBanner message={createError} />
                  <PrimaryButton
                    label="Create admin"
                    onPress={() => void createAdmin()}
                    loading={creating}
                    disabled={!name.trim() || !username.trim() || !password}
                  />
                </View>
              ) : null}

              <View style={styles.adminList}>
                {admins.map((admin) => {
                  const isSelf = admin.id === user?.id;
                  const deleteDisabled = isSelf || admins.length <= 1;
                  return (
                    <View key={admin.id} style={styles.adminRow}>
                      <Avatar name={admin.name} admin size={42} />
                      <View style={styles.adminText}>
                        <Text style={styles.adminName} numberOfLines={1}>
                          {admin.name}
                          {isSelf ? " (You)" : ""}
                        </Text>
                        <Text style={styles.adminUsername} numberOfLines={1}>
                          @{admin.username}
                        </Text>
                        <Text style={styles.adminMeta} numberOfLines={1}>
                          Created {formatDate(admin.createdAt)}
                        </Text>
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Delete admin ${admin.name}`}
                        accessibilityState={{ disabled: deleteDisabled }}
                        disabled={deleteDisabled || Boolean(busyId)}
                        onPress={() => void deleteAdmin(admin)}
                        style={({ pressed }) => [
                          styles.deleteButton,
                          {
                            opacity:
                              deleteDisabled || busyId
                                ? 0.35
                                : pressed
                                  ? 0.65
                                  : 1,
                          },
                        ]}
                      >
                        {busyId === admin.id ? (
                          <ActivityIndicator size="small" color={colors.danger} />
                        ) : (
                          <Trash2
                            size={19}
                            color={colors.danger}
                            strokeWidth={2.2}
                          />
                        )}
                      </Pressable>
                    </View>
                  );
                })}
              </View>

              <View style={styles.footerBadge}>
                <CheckCircle2 size={14} color={colors.success} strokeWidth={2.2} />
                <Text style={styles.footerText}>
                  Every change is made live in the admin database.
                </Text>
              </View>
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
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: spacing.xxl,
  },
  loadingText: { fontSize: 11, color: colors.muted },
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
  summaryRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  summaryTextWrap: { flex: 1, gap: 2 },
  summaryTitle: { fontSize: 14, fontWeight: "800", color: colors.ink },
  summaryHint: { fontSize: 10.5, lineHeight: 15, color: colors.muted },
  addButton: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  createCard: {
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    padding: spacing.md,
  },
  createTitle: { fontSize: 13, fontWeight: "800", color: colors.ink },
  adminList: { gap: spacing.sm },
  adminRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    backgroundColor: colors.surface,
    padding: spacing.md,
  },
  adminText: { flex: 1, gap: 2 },
  adminName: { fontSize: 13.5, fontWeight: "800", color: colors.ink },
  adminUsername: { fontSize: 11, color: colors.muted },
  adminMeta: { fontSize: 10, color: colors.faint },
  deleteButton: {
    width: 40,
    height: 40,
    borderRadius: radii.md,
    backgroundColor: colors.dangerSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  footerBadge: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  footerText: { fontSize: 10, color: colors.faint, fontWeight: "600" },
});
