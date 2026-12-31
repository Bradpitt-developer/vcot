import React, { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  CheckCircle2,
  ClipboardPenLine,
  Lock,
  ShieldAlert,
  UserRound,
} from "lucide-react-native";

import { Avatar } from "../../components/Avatar";
import { PrimaryButton } from "../../components/Buttons";
import { EmptyState } from "../../components/EmptyState";
import { ErrorBanner, FieldLabel, TextField } from "../../components/Form";
import { QuantityStepper } from "../../components/QuantityStepper";
import { SelectField, type SelectOption } from "../../components/SelectSheet";
import { colors, radii, spacing } from "../../constants/theme";
import { useToast } from "../../context/ToastContext";
import { data } from "../../services/data";
import type {
  CompletedLotFolding,
  FoldingStatus,
  ManagerHomeData,
  ProductionLot,
} from "../../types";
import { errorMessage } from "../../utils/format";

type Props = {
  home: ManagerHomeData;
  onSaved: () => void;
};

const REQUIRED_OPERATIONS = [
  "Cutting",
  "Interlock",
  "Kamarpatti",
  "Bottom",
  "Dori",
  "Nada",
  "Dhoka",
  "Folding",
] as const;

export function ProductionWorkflowCard({ home, onSaved }: Props) {
  const { showToast } = useToast();
  const [activeLot, setActiveLot] = useState<ProductionLot | null>(null);
  const [lotLoading, setLotLoading] = useState(false);
  const [lotError, setLotError] = useState<string | null>(null);
  const [lotNo, setLotNo] = useState("");
  const [employeeId, setEmployeeId] = useState<string | null>(null);
  const [operationId, setOperationId] = useState<string | null>(null);
  const [meter, setMeter] = useState("");
  const [width, setWidth] = useState("");
  const [panel, setPanel] = useState("");
  const [remarks, setRemarks] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [foldingStatus, setFoldingStatus] = useState<FoldingStatus | null>(null);
  const [foldingPcs, setFoldingPcs] = useState("");
  const [completedFolding, setCompletedFolding] = useState<CompletedLotFolding | null>(null);
  const [completedInput, setCompletedInput] = useState("");
  const [unfinishedInput, setUnfinishedInput] = useState("");
  const [foldingSaving, setFoldingSaving] = useState(false);
  const [foldingEditError, setFoldingEditError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const operationMap = useMemo(
    () => new Map(home.operations.map((operation) => [operation.name.toLowerCase(), operation])),
    [home.operations]
  );

  const availableOperations = useMemo(
    () =>
      activeLot
        ? activeLot.availableOperations
            .map((name) => operationMap.get(name.toLowerCase()))
            .filter((operation): operation is (typeof home.operations)[number] => Boolean(operation))
        : [],
    [activeLot, home.operations, operationMap]
  );

  const assignments = home.assignments ?? [];

  const allowsStep = (step: string, lotNo: string | null): boolean => {
    const wantedStep = step.trim().toLowerCase();
    const wantedLot = lotNo?.trim().toLowerCase() ?? null;
    return assignments.some((assignment) => {
      if (assignment.workStep.trim().toLowerCase() !== wantedStep) return false;
      if (assignment.lotNo === null) return true;
      return wantedLot !== null && assignment.lotNo.trim().toLowerCase() === wantedLot;
    });
  };

  const allowedStepNames = useMemo(() => {
    const lotKey = activeLot?.lotNo.trim().toLowerCase() ?? null;
    return new Set(
      assignments
        .filter((assignment) => assignment.lotNo === null || (lotKey !== null && assignment.lotNo.trim().toLowerCase() === lotKey))
        .map((assignment) => assignment.workStep.trim().toLowerCase())
    );
  }, [assignments, activeLot?.lotNo]);

  const operationOptions: SelectOption[] = availableOperations
    .filter((operation) => allowedStepNames.has(operation.name.trim().toLowerCase()))
    .map((operation) => ({
      value: operation.id,
      label: operation.name,
      hint: "Next step",
    }));

  const cuttingOperation = home.operations.find(
    (operation) => operation.name.toLowerCase() === "cutting"
  );

  const filterOperationId = activeLot ? operationId : cuttingOperation?.id;

  const visibleEmployees = filterOperationId
    ? home.employees.filter((employee) =>
        employee.operations.some((operation) => operation.id === filterOperationId)
      )
    : [];

  const filteredEmployeeOptions: SelectOption[] = visibleEmployees.map((employee) => ({
    value: employee.id,
    label: employee.name,
    hint: employee.operations.map((operation) => operation.name).join(", "),
  }));

  const selectedOperation = operationId
    ? home.operations.find((operation) => operation.id === operationId)
    : undefined;

  const isFoldingStep = selectedOperation?.name.toLowerCase() === "folding";
  const foldingPcsNumber = Number(foldingPcs);
  const foldingPcsValid =
    !isFoldingStep ||
    (foldingPcs.trim() !== "" &&
      Number.isInteger(foldingPcsNumber) &&
      foldingPcsNumber >= 1 &&
      foldingPcsNumber <= (activeLot?.quantity ?? 0));

  useEffect(() => {
    setFoldingStatus(null);
    setFoldingPcs("");
  }, [operationId, activeLot?.id]);

  useEffect(() => {
    if (
      employeeId &&
      !visibleEmployees.some((employee) => employee.id === employeeId)
    ) {
      setEmployeeId(null);
    }
  }, [employeeId, visibleEmployees]);

  useEffect(() => {
    if (
      activeLot &&
      availableOperations.length > 0 &&
      (!operationId ||
        !availableOperations.some((operation) => operation.id === operationId))
    ) {
      setOperationId(availableOperations[0].id);
      return;
    }

    if (!activeLot) {
      setOperationId(null);
    }
  }, [activeLot, availableOperations, operationId]);

  useEffect(() => {
    if (
      employeeId &&
      !home.employees.some((employee) => employee.id === employeeId)
    ) {
      setEmployeeId(null);
    }
  }, [employeeId, home.employees]);

  useEffect(() => {
    const trimmed = lotNo.trim();
    let cancelled = false;

    if (!trimmed) {
      setActiveLot(null);
      setLotLoading(false);
      setLotError(null);
      return () => {
        cancelled = true;
      };
    }

    const timer = setTimeout(async () => {
      setLotLoading(true);
      setLotError(null);

      try {
        const result = await data.managerLot(trimmed);
        if (!cancelled) {
          setActiveLot(result);
        }
      } catch (loadError) {
        if (!cancelled) {
          setActiveLot(null);
          setLotError(errorMessage(loadError));
        }
      } finally {
        if (!cancelled) {
          setLotLoading(false);
        }
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [lotNo]);

  useEffect(() => {
    const trimmed = lotNo.trim();
    let cancelled = false;

    if (!trimmed || lotLoading || activeLot) {
      setCompletedFolding(null);
      setFoldingEditError(null);
      return () => {
        cancelled = true;
      };
    }

    void data
      .completedLotFolding(trimmed)
      .then((result) => {
        if (cancelled) return;
        setCompletedFolding(result);
        if (result) {
          setCompletedInput(String(result.completedFolding));
          setUnfinishedInput(String(result.unfinishedFolding));
        }
      })
      .catch(() => {
        if (!cancelled) setCompletedFolding(null);
      });

    return () => {
      cancelled = true;
    };
  }, [lotNo, lotLoading, activeLot?.id]);

  async function handleSaveCompletedFolding() {
    if (!completedFolding) return;
    const completed = Number(completedInput);
    const unfinished = Number(unfinishedInput);
    if (
      !/^\d+$/.test(completedInput.trim()) ||
      !/^\d+$/.test(unfinishedInput.trim()) ||
      completed > completedFolding.quantity ||
      unfinished > completedFolding.quantity
    ) {
      setFoldingEditError(
        `Enter whole numbers from 0 to ${completedFolding.quantity}.`
      );
      return;
    }
    if (completed + unfinished !== completedFolding.quantity) {
      setFoldingEditError(
        `Completed folding and unfinished folding must add up to ${completedFolding.quantity} pcs.`
      );
      return;
    }

    setFoldingSaving(true);
    setFoldingEditError(null);
    try {
      const updated = await data.updateCompletedLotFolding(completedFolding.lotId, {
        completedFolding: completed,
        unfinishedFolding: unfinished,
      });
      setCompletedFolding(updated);
      setCompletedInput(String(updated.completedFolding));
      setUnfinishedInput(String(updated.unfinishedFolding));
      showToast(
        updated.fullyCompleted
          ? `Lot ${updated.lotNo} fully completed.`
          : `Lot ${updated.lotNo} folding updated.`,
        "success"
      );
    } catch (updateError) {
      setFoldingEditError(errorMessage(updateError));
    } finally {
      setFoldingSaving(false);
    }
  }

  async function handleCreateLot() {
    if (!employeeId) {
      setLotError("Select an employee first.");
      return;
    }

    if (!lotNo.trim()) {
      setLotError("Enter the lot number.");
      return;
    }

    if (!meter.trim() || !width.trim() || !panel.trim()) {
      setLotError("Meter, width and panel are compulsory.");
      return;
    }

    const numbers = [meter, width, panel].map((value) =>
      Number(value.replace(/,/g, "").trim())
    );

    if (numbers.some((value) => !Number.isFinite(value) || value < 0)) {
      setLotError("Meter, width and panel must be valid numbers.");
      return;
    }

    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) {
      setLotError("Quantity must be a whole number from 1 to 1,000,000.");
      return;
    }

    setSubmitting(true);
    setLotError(null);

    try {
      const lot = await data.createProductionLot({
        employeeId,
        lotNo: lotNo.trim(),
        meter: numbers[0],
        width: numbers[1],
        panel: numbers[2],
        remarks: remarks.trim() || undefined,
        quantity,
      });

      showToast(`Lot ${lot.lotNo} started.`, "success");
      setMeter("");
      setWidth("");
      setPanel("");
      setRemarks("");
      setQuantity(1);
      setActiveLot(lot);
      onSaved();
    } catch (createError) {
      setLotError(errorMessage(createError));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCompleteStep() {
    if (!activeLot) {
      setLotError("Enter an active lot number first.");
      return;
    }

    if (!employeeId || !operationId) {
      setLotError("Select an employee and the next operation.");
      return;
    }

    if (isFoldingStep && !foldingStatus) {
      setLotError("Choose finished folding or unfinished folding.");
      return;
    }

    if (!foldingPcsValid) {
      setLotError(
        `Enter ${foldingStatus === "unfinished" ? "unfinished" : "finished"} pieces from 1 to ${activeLot.quantity}.`
      );
      return;
    }

    setSubmitting(true);
    setLotError(null);

    try {
      const updated = await data.completeProductionStep({
        lotId: activeLot.id,
        employeeId,
        operationId,
        ...(isFoldingStep && foldingStatus ? { foldingStatus } : {}),
        ...(isFoldingStep ? { foldingPcs: foldingPcsNumber } : {}),
      });

      showToast(
        updated.status === "completed"
          ? foldingStatus === "unfinished"
            ? `Lot ${updated.lotNo} completed (${foldingPcsNumber} unfinished folding).`
            : `Lot ${updated.lotNo} completed (${foldingPcsNumber} finished folding).`
          : `${selectedOperation?.name || "Step"} saved for lot ${updated.lotNo}.`,
        "success"
      );

      if (updated.status === "completed") {
        setActiveLot(null);
      } else {
        setActiveLot(updated);
      }
      onSaved();
    } catch (completeError) {
      setLotError(errorMessage(completeError));
    } finally {
      setSubmitting(false);
    }
  }

  const shownLotNo = lotNo.trim();
  const completed = new Set(activeLot?.completedOperations || []);

  return (
    <View style={styles.workflowCard}>
      <View style={styles.workflowHeader}>
        <View style={styles.workflowIcon}>
          <ClipboardPenLine size={20} color={colors.primaryDark} strokeWidth={2.2} />
        </View>
        <View style={styles.workflowHeaderText}>
          <Text style={styles.workflowTitle}>Production workflow</Text>
          <Text style={styles.workflowSubtitle}>
            Enter the lot number to continue or start it
          </Text>
        </View>
      </View>

      {assignments.length === 0 ? (
        <View style={styles.accessNotice}>
          <ShieldAlert size={15} color={colors.warning} strokeWidth={2.2} />
          <Text style={styles.accessNoticeText}>
            No work steps or lots are assigned to you yet. Ask your admin to assign them.
          </Text>
        </View>
      ) : null}

      <TextField
        label="Lot number"
        required
        value={lotNo}
        onChangeText={(value) => {
          setLotNo(value);
          setLotError(null);
        }}
        placeholder="e.g. 7001"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={40}
        returnKeyType="done"
      />

      {lotLoading ? (
        <View style={styles.loadingRow}>
          <ActivityIndicator color={colors.primary} />
          <Text style={styles.loadingText}>Checking lot {shownLotNo}…</Text>
        </View>
      ) : null}

      {lotError ? (
        <View style={styles.errorWrap}>
          <ErrorBanner message={lotError} />
        </View>
      ) : null}

      {activeLot ? (
        <View style={styles.stepSection}>
          <View style={styles.divider} />
          <View style={styles.stepHeader}>
            <View>
              <Text style={styles.stepEyebrow}>ACTIVE LOT</Text>
              <Text style={styles.stepTitle}>Assign the next step</Text>
            </View>
            <View style={styles.lockedQuantity}>
              <Lock size={13} color={colors.muted} strokeWidth={2.4} />
              <Text style={styles.lockedQuantityText}>{activeLot.quantity} pcs</Text>
            </View>
          </View>

          <View style={styles.progressList}>
            {REQUIRED_OPERATIONS.map((operation) => {
              const done = completed.has(operation);
              const allowed = allowedStepNames.has(operation.toLowerCase());
              return (
                <View
                  key={operation}
                  style={[styles.progressStep, !allowed && styles.progressStepLocked]}
                >
                  {allowed ? (
                    <CheckCircle2
                      size={14}
                      color={done ? colors.success : colors.faint}
                      strokeWidth={2.2}
                    />
                  ) : (
                    <Lock size={13} color={colors.disabled} strokeWidth={2.2} />
                  )}
                  <Text
                    style={[
                      styles.progressStepText,
                      done && styles.progressStepDone,
                      !allowed && styles.progressStepTextLocked,
                    ]}
                  >
                    {operation}
                  </Text>
                </View>
              );
            })}
          </View>

          <SelectField
            label="Next operation"
            placeholder="Select operation"
            value={operationId}
            options={operationOptions}
            onChange={(value) => {
              setOperationId(value);
              setLotError(null);
            }}
            emptyText="The next step is not assigned to you for this lot."
            icon={<ClipboardPenLine size={17} color={colors.muted} strokeWidth={2} />}
          />

          <SelectField
            label="Assign employee"
            placeholder="Select employee"
            value={employeeId}
            options={filteredEmployeeOptions}
            onChange={(value) => {
              setEmployeeId(value);
              setLotError(null);
            }}
            emptyText="No employees assigned to this operation. Admin can add them in People."
            icon={<UserRound size={17} color={colors.muted} strokeWidth={2} />}
          />

          {isFoldingStep ? (
            <View style={styles.foldingChoice}>
              <FieldLabel label="Folding status" required />
              <View style={styles.foldingOptions}>
                {(
                  [
                    { value: "finished", label: "Finished folding", hint: "Enter finished pcs" },
                    { value: "unfinished", label: "Unfinished folding", hint: "Enter unfinished pcs" },
                  ] as const
                ).map((option) => {
                  const selected = foldingStatus === option.value;
                  return (
                    <Pressable
                      key={option.value}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      onPress={() => {
                        setFoldingStatus(option.value);
                        setFoldingPcs("");
                        setLotError(null);
                      }}
                      style={({ pressed }) => [
                        styles.foldingOption,
                        selected && styles.foldingOptionSelected,
                        pressed && styles.foldingOptionPressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.foldingOptionLabel,
                          selected && styles.foldingOptionLabelSelected,
                        ]}
                      >
                        {option.label}
                      </Text>
                      <Text style={styles.foldingOptionHint}>{option.hint}</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}

          {isFoldingStep && foldingStatus ? (
            <TextField
              label={
                foldingStatus === "finished"
                  ? "Finished pieces"
                  : "Unfinished pieces"
              }
              required
              hint={`Out of ${activeLot?.quantity ?? 0} pcs`}
              placeholder={`1 to ${activeLot?.quantity ?? 0}`}
              keyboardType="number-pad"
              maxLength={7}
              value={foldingPcs}
              onChangeText={(value) => {
                setFoldingPcs(value.replace(/\D/g, "").slice(0, 7));
                setLotError(null);
              }}
            />
          ) : null}

          <PrimaryButton
            label={
              availableOperations.length > 0
                ? `Assign ${selectedOperation?.name || "next step"}`
                : "Lot completed"
            }
            onPress={handleCompleteStep}
            loading={submitting}
            disabled={
              !employeeId ||
              !operationId ||
              availableOperations.length === 0 ||
              (isFoldingStep && !foldingStatus) ||
              !foldingPcsValid
            }
          />
        </View>
      ) : null}

      {!lotLoading && !activeLot && completedFolding ? (
        <View style={styles.completedFoldingSection}>
          <View style={styles.divider} />
          <View style={styles.stepHeader}>
            <View>
              <Text style={styles.stepEyebrow}>COMPLETED LOT FOLDING</Text>
              <Text style={styles.stepTitle}>Lot {completedFolding.lotNo}</Text>
            </View>
            <View style={styles.quantitySummary}>
              <Text style={styles.quantitySummaryLabel}>Total</Text>
              <Text style={styles.quantitySummaryValue}>{completedFolding.quantity} pcs</Text>
            </View>
          </View>
          <Text style={styles.hint}>
            Last updated by {completedFolding.employeeName}. Both fields are editable and must add up to {completedFolding.quantity} pcs.
          </Text>
          {Number(unfinishedInput) === 0 && completedInput !== "" ? (
            <View style={styles.fullyCompletedBadge}>
              <Text style={styles.fullyCompletedText}>Fully completed</Text>
            </View>
          ) : null}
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
                    : String(Math.max(0, completedFolding.quantity - Number(cleaned)))
                );
                setFoldingEditError(null);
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
                    : String(Math.max(0, completedFolding.quantity - Number(cleaned)))
                );
                setFoldingEditError(null);
              }}
              containerStyle={styles.columnField}
            />
          </View>
          {foldingEditError ? <ErrorBanner message={foldingEditError} /> : null}
          <PrimaryButton
            label="Save folding update"
            icon={<CheckCircle2 size={17} color={colors.white} />}
            loading={foldingSaving}
            onPress={() => void handleSaveCompletedFolding()}
            disabled={foldingSaving}
          />
          <Text style={styles.hint}>
            The lot cycle is already finished and the lot number can be reused. Updating these fields changes the Completed report and activity history.
          </Text>
        </View>
      ) : null}

      {!lotLoading && !activeLot && shownLotNo ? (
        <View style={styles.newLotSection}>
          <View style={styles.divider} />
          <View style={styles.newLotHeader}>
            <View>
              <Text style={styles.stepEyebrow}>NEW LOT</Text>
              <Text style={styles.stepTitle}>Start with Cutting</Text>
            </View>
            <View style={styles.quantitySummary}>
              <Text style={styles.quantitySummaryLabel}>Quantity</Text>
              <Text style={styles.quantitySummaryValue}>{quantity} pcs</Text>
            </View>
          </View>

          <SelectField
            label="Assign to employee"
            placeholder="Select employee"
            value={employeeId}
            options={filteredEmployeeOptions}
            onChange={(value) => {
              setEmployeeId(value);
              setLotError(null);
            }}
            emptyText="No employees assigned to this operation. Admin can add them in People."
            icon={<UserRound size={17} color={colors.muted} strokeWidth={2} />}
          />

          <TextField
            label="Meter"
            required
            keyboardType="decimal-pad"
            value={meter}
            onChangeText={setMeter}
            placeholder="e.g. 12.5"
          />

          <View style={styles.twoColumns}>
            <TextField
              label="Width"
              required
              keyboardType="decimal-pad"
              value={width}
              onChangeText={setWidth}
              placeholder="e.g. 1.5"
              containerStyle={styles.columnField}
            />
            <TextField
              label="Panel"
              required
              keyboardType="decimal-pad"
              value={panel}
              onChangeText={setPanel}
              placeholder="e.g. 4"
              containerStyle={styles.columnField}
            />
          </View>

          <TextField
            label="Remarks"
            hint="Text and digits"
            value={remarks}
            onChangeText={setRemarks}
            placeholder="e.g. client, fabric or instructions"
            maxLength={300}
            returnKeyType="done"
          />

          <View style={styles.quantityBlock}>
            <FieldLabel label="Quantity" required />
            <QuantityStepper value={quantity} onChange={setQuantity} />
          </View>

          {!allowsStep("Cutting", shownLotNo || null) ? (
            <View style={styles.accessNotice}>
              <Lock size={14} color={colors.warning} strokeWidth={2.2} />
              <Text style={styles.accessNoticeText}>
                Cutting is not assigned to you for lot {shownLotNo}.
              </Text>
            </View>
          ) : null}

          <PrimaryButton
            label="Start Cutting"
            onPress={handleCreateLot}
            loading={submitting}
            disabled={
              !employeeId ||
              !lotNo.trim() ||
              !meter.trim() ||
              !width.trim() ||
              !panel.trim() ||
              !allowsStep("Cutting", shownLotNo || null) ||
              quantity < 1 ||
              quantity > 1_000_000
            }
          />
        </View>
      ) : null}

      {!shownLotNo ? (
        <EmptyState
          title="Enter a lot number"
          message="Type 7001 or another lot number to see what is next."
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  workflowCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.lineSoft,
    padding: spacing.lg,
    gap: spacing.md,
  },
  workflowHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  workflowIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  workflowHeaderText: {
    flex: 1,
  },
  workflowTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  workflowSubtitle: {
    color: colors.muted,
    fontSize: 10,
    fontWeight: "500",
    marginTop: 2,
    lineHeight: 14,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  loadingText: {
    color: colors.muted,
    fontSize: 11,
    fontWeight: "500",
  },
  errorWrap: {
    marginTop: -spacing.xs,
  },
  stepSection: {
    gap: spacing.md,
  },
  newLotSection: {
    gap: spacing.md,
  },
  divider: {
    height: 1,
    backgroundColor: colors.lineSoft,
  },
  stepHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  newLotHeader: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  stepEyebrow: {
    color: colors.primaryDark,
    fontSize: 9.5,
    fontWeight: "800",
    letterSpacing: 0.8,
  },
  stepTitle: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: -0.2,
    marginTop: 2,
  },
  lockedQuantity: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: spacing.sm,
    paddingVertical: 7,
  },
  lockedQuantityText: {
    color: colors.muted,
    fontSize: 10.5,
    fontWeight: "800",
  },
  progressList: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  progressStep: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.canvas,
    paddingVertical: 5,
    paddingHorizontal: spacing.sm,
  },
  progressStepText: {
    color: colors.faint,
    fontSize: 9.5,
    fontWeight: "600",
  },
  progressStepDone: {
    color: colors.success,
    fontWeight: "700",
  },
  progressStepLocked: {
    backgroundColor: colors.lineSoft,
  },
  progressStepTextLocked: {
    color: colors.disabled,
  },
  accessNotice: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: colors.warningSoft,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  accessNoticeText: {
    flex: 1,
    fontSize: 11.5,
    fontWeight: "600",
    color: colors.warning,
    lineHeight: 16,
  },
  quantityBlock: {
    gap: spacing.sm,
  },
  quantitySummary: {
    alignItems: "flex-end",
  },
  quantitySummaryLabel: {
    color: colors.faint,
    fontSize: 9,
    fontWeight: "700",
    letterSpacing: 0.5,
    textTransform: "uppercase",
  },
  quantitySummaryValue: {
    color: colors.ink,
    fontSize: 15,
    fontWeight: "800",
    marginTop: 2,
  },
  twoColumns: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  columnField: {
    flex: 1,
  },
  completedFoldingSection: {
    gap: spacing.md,
  },
  hint: {
    fontSize: 11,
    lineHeight: 16,
    color: colors.muted,
  },
  fullyCompletedBadge: {
    alignSelf: "flex-start",
    backgroundColor: colors.successSoft,
    borderRadius: radii.pill,
    paddingVertical: 5,
    paddingHorizontal: spacing.md,
  },
  fullyCompletedText: {
    fontSize: 11,
    fontWeight: "800",
    color: colors.success,
  },
  foldingChoice: {
    gap: spacing.sm,
  },
  foldingOptions: {
    flexDirection: "row",
    gap: spacing.sm,
  },
  foldingOption: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    gap: 3,
  },
  foldingOptionSelected: {
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
  },
  foldingOptionPressed: {
    opacity: 0.75,
  },
  foldingOptionLabel: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: "800",
    textAlign: "center",
  },
  foldingOptionLabelSelected: {
    color: colors.primaryDark,
  },
  foldingOptionHint: {
    color: colors.muted,
    fontSize: 9.5,
    fontWeight: "500",
    textAlign: "center",
  },
});
