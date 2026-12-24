import { showAppToast, showAppConfirm, showAppPrompt } from "./ui-dialogs.js?v=20261224-ux-phase2";
import {
    isValidTimezone,
    getLocalTimezone,
    formatTimezoneGmt,
    getSupportedTimezones,
    populateTimezoneSelect,
    formatCurrentClockInTimezone,
} from "./modules/timezones.js?v=20261224-modular";
import {
    escapeHtml,
    toMoneyValue,
    formatMoney,
    normalizePayPalLink,
    normalizeMeetingUrl,
    resizeImageToDataUrl,
    buildProfileVideoHtml,
    getReviewTimestamp,
    getStudentRegisteredAtMs,
    formatStudentRegistrationDate,
} from "./modules/formatters.js?v=20261224-modular";
import {
    setStatus,
    setAppLoading,
    withAppLoading,
    setButtonLoading,
    withButtonLoading,
    normalizeAppsScriptStudentError,
    isAlreadyDeletedCalendarEvent,
} from "./modules/uiFeedback.js?v=20261224-modular";
import {
    sortReviews,
    buildPublicReviewCardHtml,
    buildAdminReviewCardHtml,
} from "./modules/reviewsRenderer.js?v=20261224-modular";
import { buildTeacherStudentCardHtml } from "./modules/studentCardRenderer.js?v=20261224-modular";
import { cacheDomElements } from "./modules/domRegistry.js?v=20261225-split";
import { createStudentActionsModule } from "./modules/student/studentActions.js?v=20261225-split";
import { createStudentBookingsUiModule } from "./modules/student/studentBookingsUi.js?v=20261225-split";
import { initVisitorAnalytics } from "./modules/visitorAnalytics.js?v=20261225-analytics";
import {
    createInitialBookingSettings,
    ensureBookingSettingsShape,
    getDefaultBookingSettings,
    saveBookingSettingsToCloud,
} from "./logic/bookingSettingsStore.js?v=20261217-teacher-timezone-v1";
import {
    createInitialContactSettings,
    saveContactSettingsToCloud,
    buildWhatsAppUrl,
} from "./logic/contactSettingsStore.js";
import {
    submitGuestBooking,
} from "./logic/guestBookingFlow.js?v=20261217-teacher-timezone-v1";
import {
    renderTeacherBookings,
    cancelBooking,
    deleteCanceledBooking,
    rescheduleBooking,
    resizeBookingDuration,
    clearAllBookings,
} from "./logic/teacherBookingAdmin.js?v=20260811-resource-optimization-v1";
import {
    bootstrapTeacherAccess,
    resolveUserRole,
} from "./logic/authFlows.js";
import {
    MIN_BOOKING_LEAD_MINUTES,
    getSchedulableSlots,
    getAvailableSlots,
    getBookedSlotsMap,
    findBookingConflict,
    addDaysToDateKey,
    getZonedParts,
    zonedDateTimeToUtcMs,
} from "./logic/bookingAvailability.js";
import {
    getLessonAccessState,
} from "./logic/lessonAccess.js";
import {
    getBookingSlotClaimId,
    getBookingIntervalClaimIds,
    getLessonEndAt,
    isLessonHistorical,
    isChargeableLateCancellation,
    shouldConsumeLesson,
} from "./logic/bookingSafety.js";
import {
    CALENDAR_SYNC_STATES,
    buildPendingCalendarState,
    dedupeCalendarMirrors,
} from "./logic/calendarSyncSafety.js";
import {
    createNotificationJob,
} from "./logic/notificationSafety.js";
import { getPackageLessonChargeCents } from "./logic/pricingSafety.js";
import {
    createInitialProfileSettings,
    createInitialReviews,
    loadLocalProfileSettings,
    saveLocalProfileSettings,
    loadCloudProfileSettings,
    saveCloudProfileSettings,
    loadLocalReviews,
    saveLocalReviews,
    loadCloudReviews,
    addReviewToCloud,
    deleteReviewFromCloud,
} from "./logic/profileAndReviewsStore.js?v=20260811-resource-optimization-v1";

const DAY_KEYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const GOOGLE_BUSY_REFRESH_MS = 10 * 60 * 1000;
const STUDENT_CHANGE_CUTOFF_MS = 12 * 60 * 60 * 1000;
const BUSY_BLOCKS_CACHE_MS = 60000;
const LESSON_FEEDBACK_BASELINE = {
    studentCount: 93,
    averages: {
        reassurance: 4.9,
        clarity: 5.0,
        progress: 4.9,
        preparation: 4.9,
    },
};

const state = {
    bookingSettings: ensureBookingSettingsShape(createInitialBookingSettings()),
    contactSettings: createInitialContactSettings(),
    profileSettings: loadLocalProfileSettings("teacher_profile_v1", createInitialProfileSettings()),
    reviews: loadLocalReviews("teacher_reviews_v1", createInitialReviews()),
    reviewsSortMode: "newest",
    reviewsExpanded: false,
    reviewsLoadedAll: false,
    reviewsMayHaveMore: true,
    reviewsLoadInFlight: null,
    selectedPackage: null,
    reservedPaidLessons: 0,
    pendingLateCancellationCount: 0,
    runtimeBusyBlocks: [],
    selectedSlotMs: null,
    selectedDateKey: "",
    visibleDateKey: "",
    bookingWeekOffset: 0,
    currentUser: null,
    currentRole: "",
    studentProfile: null,
    studentAuthMode: "login",
    teacherUser: null,
    teacherRole: "",
    bookingCache: new Map(),
    teacherCalendarWeekOffset: 0,
    teacherCalendarView: "week",
    teacherCalendarDrag: null,
    teacherCalendarResize: null,
    teacherCalendarTouch: null,
    studentBookingsUnsubscribe: null,
    studentBookingsRefreshTimer: null,
    studentBookingsFingerprint: "",
    studentBookingRows: [],
    studentHistoryLoaded: false,
    studentBookingsUid: "",
    teacherRevenueTotal: 0,
    teacherCalendarStatistics: {},
    studentCache: new Map(),
    googleCalendarMessage: "",
    googleCalendarConnected: false,
    busyRefreshTimer: null,
    teacherCalendarRefreshTimer: null,
    teacherBookingsUnsubscribe: null,
    teacherBookingsRefreshTimer: null,
    teacherStudentsRefreshTimer: null,
    teacherStudentsLastRefreshAt: 0,
    teacherLastCalendarRefreshAt: 0,
    balanceReconcileTimer: null,
    studentProfileUnsubscribe: null,
    lessonFeedbackRatings: {
        preparation: 0,
        clarity: 0,
        reassurance: 0,
        progress: 0,
    },
    lessonFeedbackDismissedBookingId: "",
    pendingLessonFeedbackBooking: null,
    lessonFeedbackSummaryUnsubscribe: null,
    teacherLessonFeedbackUnsubscribe: null,
    teacherLessonFeedbackRefreshTimer: null,
    teacherLessonFeedbackLoaded: false,
    preplyStatisticsSyncTimer: null,
    busyRefreshInFlight: null,
    googleCalendarModuleLoading: null,
    publicSettingsLoaded: false,
    bookingCalendarLoaded: false,
    publicSettingsInFlight: null,
    bookingCalendarInFlight: null,
    bookingSubmissionInFlight: false,
    busyBlocksFetchedAt: 0,
    busyBlocksRangeDays: 0,
    busySyncReady: false,
    busySyncMessage: "",
    rescheduleModal: {
        role: "",
        bookingId: "",
        booking: null,
        weekOffset: 0,
        selectedSlot: 0,
        allowCustom: false,
    },
};

const els = {};

function qs(id) {
    return document.getElementById(id);
}

function cacheDom() {
    cacheDomElements(els);
}

function isLocalDevHost() {
    const host = window.location.hostname || "";
    return host === "localhost" || host === "127.0.0.1" || host === "";
}

function loadScriptOnce(src) {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing?.dataset.loaded === "true") return Promise.resolve();
    if (existing) {
        return new Promise((resolve, reject) => {
            existing.addEventListener("load", () => resolve(), { once: true });
            existing.addEventListener("error", () => reject(new Error(`Could not load ${src}`)), { once: true });
        });
    }
    return new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = src;
        script.defer = true;
        script.addEventListener("load", () => {
            script.dataset.loaded = "true";
            resolve();
        }, { once: true });
        script.addEventListener("error", () => reject(new Error(`Could not load ${src}`)), { once: true });
        document.head.appendChild(script);
    });
}

async function ensureGoogleCalendarModuleLoaded() {
    if (window.connectToGoogleCalendar && window.importGoogleCalendarEventsToBusyBlocks) return;
    if (!state.googleCalendarModuleLoading) {
        state.googleCalendarModuleLoading = loadScriptOnce("./js/google-calendar.js?v=20260729-busy-reconcile-v5").finally(() => {
            state.googleCalendarModuleLoading = null;
        });
    }
    await state.googleCalendarModuleLoading;
}

function getTeacherTimezoneMode() {
    return state.bookingSettings?.timezoneMode === "manual" ? "manual" : "auto";
}

function getTeacherTimezone() {
    const saved = typeof state.bookingSettings?.timezone === "string"
        ? state.bookingSettings.timezone.trim()
        : "";
    if (isValidTimezone(saved)) return saved;
    return getLocalTimezone();
}

function getDisplayTimezone() {
    return state.studentTimezone || getLocalTimezone();
}

function syncTeacherTimezoneUi({ mode = getTeacherTimezoneMode(), timezone } = {}) {
    const resolvedMode = mode === "manual" ? "manual" : "auto";
    const isAuto = resolvedMode === "auto";
    const detectedTz = getLocalTimezone();
    const resolvedTz = isAuto
        ? detectedTz
        : (isValidTimezone(timezone) ? timezone.trim() : getTeacherTimezone());

    [els.teacherTimezone, els.teacherTimezoneSettingsSelect].forEach((selectEl) => {
        if (!selectEl) return;
        const hasOption = Array.from(selectEl.options || []).some((opt) => opt.value === resolvedTz);
        if (!hasOption) {
            populateTimezoneSelect(selectEl, resolvedTz);
        }
        selectEl.value = resolvedTz;
        selectEl.disabled = isAuto;
    });

    if (els.teacherTimezoneAutoInline) {
        els.teacherTimezoneAutoInline.checked = isAuto;
    }
    if (els.teacherTzModeAutoBtn) {
        els.teacherTzModeAutoBtn.classList.toggle("is-active", isAuto);
        els.teacherTzModeAutoBtn.setAttribute("aria-pressed", String(isAuto));
    }
    if (els.teacherTzModeManualBtn) {
        els.teacherTzModeManualBtn.classList.toggle("is-active", !isAuto);
        els.teacherTzModeManualBtn.setAttribute("aria-pressed", String(!isAuto));
    }
    if (els.teacherTimezoneSummary) {
        const displayName = resolvedTz.replace(/_/g, " ");
        const gmt = formatTimezoneGmt(resolvedTz);
        const clock = formatCurrentClockInTimezone(resolvedTz);
        const badgeClass = isAuto ? "teacher-tz-summary__badge" : "teacher-tz-summary__badge teacher-tz-summary__badge--manual";
        const badgeLabel = isAuto ? "Automatic" : "Manual";
        const detail = isAuto
            ? "Synced automatically with this device."
            : `Pinned manually (this device: ${detectedTz.replace(/_/g, " ")}).`;
        els.teacherTimezoneSummary.innerHTML = `
            <span class="${badgeClass}">${badgeLabel}</span>
            <strong>${escapeHtml(displayName)}</strong>
            <span>(${escapeHtml(gmt)})${clock ? ` · ${escapeHtml(clock)}` : ""}</span>
            <span class="small-note" style="margin: 0;">${escapeHtml(detail)}</span>
        `;
    }
}

function initializeTeacherTimezoneSelectors() {
    const initialTz = getTeacherTimezone();
    populateTimezoneSelect(els.teacherTimezone, initialTz);
    populateTimezoneSelect(els.teacherTimezoneSettingsSelect, initialTz);
    syncTeacherTimezoneUi();
}

async function syncAutoTeacherTimezoneIfNeeded({ persist = true } = {}) {
    if (state.teacherRole !== "teacher") return false;
    if (getTeacherTimezoneMode() !== "auto") return false;
    const detectedTz = getLocalTimezone();
    if (!isValidTimezone(detectedTz)) return false;
    const currentTz = typeof state.bookingSettings?.timezone === "string"
        ? state.bookingSettings.timezone.trim()
        : "";
    if (currentTz === detectedTz && state.bookingSettings?.timezoneMode === "auto") {
        return false;
    }
    state.bookingSettings.timezone = detectedTz;
    state.bookingSettings.timezoneMode = "auto";
    if (persist) {
        await saveTeacherSettings();
    }
    return true;
}

function initializeStudentTimezoneSelector() {
    if (!els.studentTimezoneSelect) return;

    const localTz = getLocalTimezone();
    const sortedTimezones = getSupportedTimezones([localTz, state.studentTimezone]);

    els.studentTimezoneSelect.innerHTML = "";

    sortedTimezones.forEach((tz) => {
        const option = document.createElement("option");
        option.value = tz;

        // Human-friendly representation of the timezone name
        const displayTzName = tz.replace(/_/g, " ");
        option.textContent = `${displayTzName} (${formatTimezoneGmt(tz)})`;
        if (tz === (state.studentTimezone || localTz)) {
            option.selected = true;
        }
        els.studentTimezoneSelect.appendChild(option);
    });

    const activeTz = state.studentTimezone || localTz;
    if (els.selectedTimezoneName) {
        els.selectedTimezoneName.textContent = activeTz.replace(/_/g, " ");
    }
    if (els.selectedTimezoneOffset) {
        els.selectedTimezoneOffset.textContent = formatTimezoneGmt(activeTz);
    }

    // Update auto-detection visual state badge
    const badgeEl = document.getElementById("timezoneAutoBadge");
    const labelEl = document.getElementById("timezoneAutoLabel");
    const isLocal = activeTz === localTz;

    if (badgeEl) {
        badgeEl.style.backgroundColor = isLocal ? "#10b981" : "#f59e0b"; // green for auto-detected, amber for custom override
    }
    if (labelEl) {
        labelEl.textContent = isLocal ? "Device Timezone" : "Custom Timezone";
        labelEl.style.color = isLocal ? "#059669" : "#d97706";
    }
}

function formatSlotTime(ts) {
    const timezone = getDisplayTimezone();
    return new Date(ts).toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: timezone,
    });
}

function getDateKey(date, timeZone = getDisplayTimezone()) {
    const parts = getZonedParts(date, timeZone);
    const year = parts.year;
    const month = String(parts.month).padStart(2, "0");
    const day = String(parts.day).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function getTimeKey(date, timeZone = getDisplayTimezone()) {
    const parts = getZonedParts(date, timeZone);
    return `${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function getScheduleStartDateKey(offset = 0, timeZone = getDisplayTimezone()) {
    const nowParts = getZonedParts(new Date(), timeZone);
    const todayKey = `${nowParts.year}-${String(nowParts.month).padStart(2, "0")}-${String(nowParts.day).padStart(2, "0")}`;
    return addDaysToDateKey(todayKey, offset * 7);
}

function formatDateKey(dateKey, options = {}) {
    const [year, month, day] = String(dateKey || "").split("-").map(Number);
    if (!year || !month || !day) return dateKey || "";
    return new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).toLocaleDateString([], {
        ...options,
        timeZone: getDisplayTimezone(),
    });
}

function formatWeekRangeLabel(offset, startKey, endKey) {
    const label = offset === 0 ? "This week" : offset === 1 ? "Next week" : `In ${offset} weeks`;
    return `${label} · ${formatDateKey(startKey, { month: "short", day: "numeric" })} - ${formatDateKey(endKey, { month: "short", day: "numeric" })}`;
}

function getCustomTeacherSlotMs(item) {
    const date = item.querySelector(".booking-resched-date")?.value || "";
    const time = item.querySelector(".booking-resched-time")?.value || "";
    if (!date || !time) return 0;
    const [year, month, day] = date.split("-").map(Number);
    const [hour, minute] = time.split(":").map(Number);
    if (!year || !month || !day || !Number.isFinite(hour) || !Number.isFinite(minute)) return 0;
    return zonedDateTimeToUtcMs(getTeacherTimezone(), year, month, day, hour, minute);
}

function getModalCustomSlotMs() {
    const date = els.rescheduleCustomDate?.value || "";
    const time = els.rescheduleCustomTime?.value || "";
    if (!date || !time) return 0;
    const [year, month, day] = date.split("-").map(Number);
    const [hour, minute] = time.split(":").map(Number);
    if (!year || !month || !day || !Number.isFinite(hour) || !Number.isFinite(minute)) return 0;
    return zonedDateTimeToUtcMs(getTeacherTimezone(), year, month, day, hour, minute);
}

function normalizePhoneNumber() {
    const prefix = (els.studentPhoneCountry?.value || "").trim();
    const raw = (els.studentPhone?.value || "").replace(/[^0-9]/g, "");
    if (!raw) return "";
    const local = raw.replace(/^0+/, "");
    return `${prefix}${local}`;
}

function isStudentSignedIn() {
    return Boolean(state.currentUser && state.currentRole === "student");
}

function getStudentName() {
    return (state.studentProfile?.name || state.currentUser?.displayName || "Student").trim();
}

function getStudentPhone() {
    return (state.studentProfile?.phone || "").trim();
}

function validPrice(value) {
    const price = Number(value);
    return Number.isFinite(price) && price > 0 && price <= 10000 ? Math.round(price * 100) / 100 : null;
}

function getConfiguredLessonPrice() {
    const match = String(state.profileSettings?.rateText || "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
    return validPrice(match?.[0]) || validPrice(state.bookingSettings?.sitePrice) || 0;
}

function getStudentTotalLessonCredits(profile = state.studentProfile || {}) {
    return Math.max(0, Math.floor(Number(profile.lessonCredits || 0)) - Number(state.pendingLateCancellationCount || 0));
}

function isUnchargedPaidBooking(booking) {
    const status = String(booking?.status || "booked").toLowerCase();
    const lessonEndAt = getLessonEndAt(booking);
    return booking?.isFreeTrial !== true
        && !booking?.balanceChargedAt
        && booking?.balanceCharged !== true
        && status !== "canceled"
        && status !== "completed"
        && lessonEndAt > Date.now();
}

function getCreditClaimId(studentUid, unit) {
    return `${studentUid}_${unit}`;
}

function getSlotClaimId(slot) {
    return getBookingSlotClaimId(slot);
}

function writeNotificationJob(writer, job) {
    const { id, ...data } = job;
    writer.set(window.db.collection("notificationJobs").doc(id), data);
}

function notificationSummaryFields(teacherJob, studentJob, operationVersion) {
    const fields = { notificationOperationVersion: Number(operationVersion || 0) };
    [["teacher", teacherJob], ["student", studentJob]].forEach(([prefix, job]) => {
        fields[`${prefix}NotificationStatus`] = job.state;
        fields[`${prefix}NotificationAttempts`] = Number(job.attempts || 0);
        fields[`${prefix}NotificationLastAttemptAt`] = Number(job.lastAttemptAt || 0);
        fields[`${prefix}NotificationNextRetryAt`] = Number(job.nextRetryAt || 0);
        fields[`${prefix}NotificationLastError`] = String(job.lastError || "");
        fields[`${prefix}NotificationSentAt`] = Number(job.sentAt || 0);
    });
    return fields;
}

function createBookingNotificationJobs(writer, bookingId, bookingData, { notifyTeacher = true } = {}) {
    const operationVersion = Number(bookingData.createdAt || Date.now());
    const teacherJob = createNotificationJob({
        bookingId,
        notificationType: "created",
        operationVersion,
        recipientType: "teacher",
        recipientEmail: notifyTeacher ? state.contactSettings?.email : "",
        actor: bookingData.source || "student",
    });
    const studentJob = createNotificationJob({
        bookingId,
        notificationType: "created",
        operationVersion,
        recipientType: "student",
        recipientEmail: bookingData.email,
        actor: bookingData.source || "student",
    });
    if (!notifyTeacher) {
        teacherJob.state = "skipped";
        teacherJob.nextRetryAt = 0;
        teacherJob.lastError = "Teacher-created lesson does not require a duplicate teacher notification.";
    }
    writeNotificationJob(writer, teacherJob);
    writeNotificationJob(writer, studentJob);
    return { teacherJob, studentJob };
}

function createEventNotificationJobs(writer, bookingId, booking, notificationType, operationVersion, actor, { notifyTeacher = true, notifyStudent = true } = {}) {
    const teacherJob = createNotificationJob({
        bookingId,
        notificationType,
        operationVersion,
        recipientType: "teacher",
        recipientEmail: notifyTeacher ? state.contactSettings?.email : "",
        actor,
    });
    const studentJob = createNotificationJob({
        bookingId,
        notificationType,
        operationVersion,
        recipientType: "student",
        recipientEmail: notifyStudent ? booking.email : "",
        actor,
    });
    if (!notifyTeacher) {
        teacherJob.state = "skipped";
        teacherJob.nextRetryAt = 0;
        teacherJob.lastError = "This notification does not require a teacher email.";
    }
    if (!notifyStudent) {
        studentJob.state = "skipped";
        studentJob.nextRetryAt = 0;
        studentJob.lastError = "This notification does not require a student email.";
    }
    writeNotificationJob(writer, teacherJob);
    writeNotificationJob(writer, studentJob);
    return { teacherJob, studentJob };
}

async function commitBookingWithReservation({ bookingRef, bookingData, publicBookingData }) {
    const studentUid = bookingData.studentUid;
    const slot = Number(bookingData.slot || 0);
    const userRef = window.db.collection("users").doc(studentUid);
    const slotClaimRef = window.db.collection("bookingSlotClaims").doc(getSlotClaimId(slot));
    const intervalClaimIds = getBookingIntervalClaimIds(slot, bookingData.durationMinutes);
    const intervalClaimRefs = intervalClaimIds.map((id) => window.db.collection("bookingSlotClaims").doc(id));
    let resolvedBookingId = bookingRef.id;
    let resolvedBookingData = bookingData;
    const legacyReservationSnap = bookingData.isFreeTrial === true
        ? null
        : await window.db.collection("bookings").where("studentUid", "==", studentUid).limit(200).get();
    const legacyReservations = legacyReservationSnap
        ? legacyReservationSnap.docs
            .map((doc) => ({ id: doc.id, ...(doc.data() || {}) }))
            .filter((booking) => isUnchargedPaidBooking(booking))
            .sort((a, b) => Number(a.createdAt || a.slot || 0) - Number(b.createdAt || b.slot || 0))
        : [];

    await window.db.runTransaction(async (transaction) => {
        const userSnap = await transaction.get(userRef);
        const slotClaimSnap = await transaction.get(slotClaimRef);
        const intervalClaimSnaps = [];
        for (const ref of intervalClaimRefs) intervalClaimSnaps.push(await transaction.get(ref));
        if (!userSnap.exists) throw new Error("Student account was not found.");

        if (slotClaimSnap.exists) {
            const existingClaim = slotClaimSnap.data() || {};
            if (existingClaim.studentUid === studentUid && existingClaim.bookingId) {
                resolvedBookingId = existingClaim.bookingId;
                return;
            }
            throw new Error("That time was just taken. Please choose another slot.");
        }
        if (intervalClaimSnaps.some((snap) => snap.exists)) {
            throw new Error("That time overlaps another lesson. Please choose another slot.");
        }

        const freshProfile = userSnap.data() || {};
        const totalCredits = Math.max(0, Math.floor(Number(freshProfile.lessonCredits || 0)));
        const allowOverdraft = freshProfile.allowOverdraft === true;
        let reservationClaimRef = null;
        let reservedCreditUnit = null;

        if (bookingData.isFreeTrial !== true && !allowOverdraft) {
            const cappedCredits = Math.min(500, Math.max(0, Math.floor(totalCredits)));
            const claimRefs = Array.from({ length: cappedCredits }, (_, index) => (
                window.db.collection("lessonCreditClaims").doc(getCreditClaimId(studentUid, index + 1))
            ));
            const claimSnaps = [];
            for (const ref of claimRefs) claimSnaps.push(await transaction.get(ref));
            const occupiedUnits = new Set();
            claimSnaps.forEach((snap, index) => { if (snap.exists) occupiedUnits.add(index + 1); });
            legacyReservations.forEach((legacyBooking) => {
                const alreadyClaimed = claimSnaps.some((snap) => snap.exists && snap.data()?.bookingId === legacyBooking.id);
                if (alreadyClaimed) return;
                const legacyUnit = claimRefs.findIndex((ref, index) => !occupiedUnits.has(index + 1));
                if (legacyUnit < 0) return;
                const unit = legacyUnit + 1;
                occupiedUnits.add(unit);
                transaction.set(claimRefs[legacyUnit], {
                    bookingId: legacyBooking.id,
                    studentUid,
                    unit,
                    slot: Number(legacyBooking.slot || 0),
                    state: "reserved",
                    createdAt: Number(legacyBooking.createdAt || Date.now()),
                    migratedFromLegacy: true,
                });
            });
            const freeIndex = claimRefs.findIndex((ref, index) => !occupiedUnits.has(index + 1));
            if (freeIndex < 0) throw new Error("You have no unreserved lesson credit left.");
            reservedCreditUnit = freeIndex + 1;
            reservationClaimRef = claimRefs[freeIndex];
        }

        const now = Date.now();
        const safeBookingData = {
            ...bookingData,
            bookingOperationId: getSlotClaimId(slot),
            slotClaimIds: [slotClaimRef.id, ...intervalClaimIds],
            consumeAfter: getLessonEndAt(bookingData),
            reservationState: bookingData.isFreeTrial === true ? "not-required" : "active",
            reservationClaimId: reservationClaimRef?.id || "",
            reservedCreditUnit: reservedCreditUnit || 0,
        };
        const notificationJobs = createBookingNotificationJobs(transaction, bookingRef.id, safeBookingData);
        Object.assign(safeBookingData, notificationSummaryFields(notificationJobs.teacherJob, notificationJobs.studentJob, safeBookingData.createdAt || now));
        transaction.set(bookingRef, safeBookingData);
        transaction.set(window.db.collection("publicBookings").doc(bookingRef.id), publicBookingData);
        transaction.set(slotClaimRef, {
            bookingId: bookingRef.id,
            studentUid,
            slot,
            createdAt: now,
        });
        intervalClaimRefs.forEach((claimRef) => transaction.set(claimRef, {
            bookingId: bookingRef.id,
            studentUid,
            slot,
            endAt: getLessonEndAt(bookingData),
            claimType: "interval",
            createdAt: now,
        }));
        if (reservationClaimRef) {
            transaction.set(reservationClaimRef, {
                bookingId: bookingRef.id,
                studentUid,
                unit: reservedCreditUnit,
                slot,
                state: "reserved",
                createdAt: now,
            });
        }
        if (bookingData.isFreeTrial === true) {
            transaction.set(window.db.collection("trialClaims").doc(studentUid), {
                studentUid,
                bookingId: bookingRef.id,
                createdAt: now,
            });
        }
        resolvedBookingData = safeBookingData;
    });

    if (resolvedBookingId !== bookingRef.id) {
        const existingRef = window.db.collection("bookings").doc(resolvedBookingId);
        const existingSnap = await existingRef.get();
        if (!existingSnap.exists) throw new Error("The existing booking could not be loaded. Please refresh and try again.");
        return { bookingRef: existingRef, bookingData: existingSnap.data() || {}, alreadyExists: true };
    }
    return { bookingRef, bookingData: resolvedBookingData, alreadyExists: false };
}

function updateStudentBalanceUi(...args) { return studentBookingsUiMod?.updateStudentBalanceUi(...args); }

function updateCourseAccessRequestUi() {
    const signedIn = isStudentSignedIn();
    const studentProfile = state.studentProfile || {};
    const requested = (studentProfile.courseAccessRequested === true || studentProfile.paymentStatus === "pending")
        && Number(studentProfile.requestedAmount || 0) > 0
        && Number(studentProfile.requestedLessons || 0) > 0;
    const requestedPkg = studentProfile.requestedPackage || "Lesson Package";

    const requestBtn = document.getElementById("requestCourseAccessBtn");
    const msgEl = document.getElementById("courseAccessRequestMsg");

    if (requestBtn) {
        requestBtn.disabled = !signedIn;
        requestBtn.textContent = requested
            ? "Request Pending Approval (choose another package to replace)"
            : "Notify Teacher (Request Credit Addition)";
    }

    if (msgEl) {
        if (!signedIn) {
            msgEl.textContent = "Sign in first to choose a package and request account credit.";
            msgEl.className = "status-line";
        } else if (studentProfile.paymentStatus === "canceled") {
            msgEl.textContent = "The teacher canceled or rejected this payment request. Choose another package and send a new request.";
            msgEl.className = "status-line status-line--error";
        } else if (Number(studentProfile.lessonCredits || 0) > 0) {
            const remainingLessons = Math.max(0, Math.floor(Number(studentProfile.lessonCredits || 0)));
            msgEl.textContent = `Active lesson credits: ${remainingLessons} lesson${remainingLessons === 1 ? "" : "s"}.`;
            msgEl.className = "status-line status-line--success";
        } else if (requested) {
            msgEl.textContent = `⏳ Payment notification sent for ${requestedPkg}. Waiting for teacher verification.`;
            msgEl.className = "status-line status-line--warning";
        } else {
            msgEl.textContent = "Select a package above and click notify once you send payment.";
            msgEl.className = "status-line";
        }
    }
}

async function requestFullCourseAccess() {
    if (!isStudentSignedIn()) {
        els.studentAuthModal?.classList.add("modal--open");
        const msgEl = document.getElementById("courseAccessRequestMsg");
        if (msgEl) setStatus(msgEl, "Please sign in or create an account first to request a package.", "error");
        return;
    }
    const pkg = state.selectedPackage;
    if (!pkg) {
        throw new Error("Choose a lesson package first.");
    }
    const msgEl = document.getElementById("courseAccessRequestMsg");

    await window.db.collection("users").doc(state.currentUser.uid).set({
        email: state.currentUser.email || "",
        name: getStudentName(),
        role: "student",
        courseAccessRequested: true,
        courseAccessRequestedAt: Date.now(),
        requestedPackage: pkg.label,
        requestedAmount: pkg.price,
        requestedLessons: pkg.lessons,
        paymentStatus: "pending",
        paymentNote: `Student notified payment for ${pkg.label}.`,
        updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });

    if (msgEl) {
        setStatus(msgEl, `✅ Notification sent to teacher for ${pkg.label}! Once verified, your account balance will be credited.`, "success");
    }
}

async function sendPasswordResetLink({ emailInput, statusElement, button }) {
    if (!window.auth || typeof window.auth.sendPasswordResetEmail !== "function") {
        setStatus(statusElement, "Firebase password reset is not available.", "error");
        return;
    }
    const email = (emailInput?.value || "").trim().toLowerCase();
    if (!email) {
        setStatus(statusElement, "Please enter your email address first.", "error");
        emailInput?.focus();
        return;
    }
    await withButtonLoading(button, "Sending...", async () => {
        setStatus(statusElement, "Sending password reset email...");
        await window.auth.sendPasswordResetEmail(email);
        setStatus(statusElement, "Password reset email sent. Check your inbox and spam/junk folder.", "success");
    });
}

function updateBookingSubmitState() {
    if (!els.bookingSubmit) return;
    els.bookingSubmit.disabled = !state.selectedSlotMs || !isStudentSignedIn();
}

function setStudentAuthMode(mode) {
    state.studentAuthMode = mode === "signup" ? "signup" : "login";
    if (els.studentAuthForm) {
        els.studentAuthForm.classList.toggle("is-signup-mode", state.studentAuthMode === "signup");
        els.studentAuthForm.classList.toggle("is-login-mode", state.studentAuthMode !== "signup");
    }
    if (els.studentNameField) {
        els.studentNameField.hidden = state.studentAuthMode !== "signup";
    }
    if (els.studentPhoneField) {
        els.studentPhoneField.hidden = state.studentAuthMode !== "signup";
    }
    if (els.studentAuthSubmit) {
        const label = els.studentAuthSubmit.querySelector(".btn__label");
        if (label) {
            label.textContent = state.studentAuthMode === "signup" ? "Create Account" : "Sign In";
        } else {
            els.studentAuthSubmit.textContent = state.studentAuthMode === "signup" ? "Create Account" : "Sign In";
        }
    }
    if (els.studentForgotPasswordBtn) {
        els.studentForgotPasswordBtn.hidden = state.studentAuthMode === "signup";
    }
    els.studentLoginModeBtn?.classList.toggle("btn--primary", state.studentAuthMode === "login");
    els.studentLoginModeBtn?.classList.toggle("btn--outline", state.studentAuthMode !== "login");
    els.studentSignupModeBtn?.classList.toggle("btn--primary", state.studentAuthMode === "signup");
    els.studentSignupModeBtn?.classList.toggle("btn--outline", state.studentAuthMode !== "signup");
    setStatus(els.studentAuthMsg, "");
}

function updateStudentAuthUi() {
    const signedIn = isStudentSignedIn();
    if (els.studentAuthBadge) {
        els.studentAuthBadge.textContent = signedIn ? (state.currentUser.email || "Student") : "Signed out";
    }
    if (els.studentAuthHint) {
        els.studentAuthHint.textContent = signedIn
            ? `Ready to book as ${getStudentName()}.`
            : "Create an account or sign in before booking.";
    }
    if (els.bookingAccountSummary) {
        els.bookingAccountSummary.textContent = signedIn
            ? `Booking as ${getStudentName()} (${state.currentUser.email || ""}).`
            : "Sign in, choose a time, then confirm your lesson.";
    }
    if (els.studentLogoutBtn) {
        els.studentLogoutBtn.hidden = !signedIn;
    }
    if (els.studentDeleteAccountBtn) {
        els.studentDeleteAccountBtn.hidden = !signedIn;
    }
    updateStudentBalanceUi();
    updateCourseAccessRequestUi();
    updateBookingSubmitState();
    updateStudentOfferUi();
}

function stopStudentProfileListener() {
    if (typeof state.studentProfileUnsubscribe === "function") {
        state.studentProfileUnsubscribe();
    }
    state.studentProfileUnsubscribe = null;
}

function maybeNotifyPendingStudentSignup(uid, userData = {}) {
    if (!uid || state.signupNotificationAttemptedUid === uid) return;
    if ((userData.role || "student") !== "student") return;
    if (Number(userData.teacherSignupNotificationSentAt || 0) > 0) return;
    const rawCreatedAt = userData.createdAt;
    const createdAtMs = typeof rawCreatedAt?.toMillis === "function"
        ? rawCreatedAt.toMillis()
        : Number(rawCreatedAt || 0);
    if (!createdAtMs || (Date.now() - createdAtMs) > 24 * 60 * 60 * 1000) return;
    state.signupNotificationAttemptedUid = uid;
    window.notifyNewStudentSignupViaAppsScript?.({
        studentId: uid,
        name: String(userData.name || "").trim(),
        email: String(userData.email || state.currentUser?.email || "").trim(),
        phone: String(userData.phone || "").trim(),
    }).then((result) => {
        if (result && result.success === false) {
            console.warn("Teacher signup notification retry was not sent:", result.message);
        }
    }).catch((error) => {
        console.warn("Teacher signup notification retry failed:", error);
    });
}

function startStudentProfileListener() {
    stopStudentProfileListener();
    if (!window.db || !state.currentUser || state.currentRole !== "student") return;
    state.studentProfileUnsubscribe = window.db
        .collection("users")
        .doc(state.currentUser.uid)
        .onSnapshot((snap) => {
            if (!snap.exists) return;
            state.studentProfile = snap.data() || {};
            maybeNotifyPendingStudentSignup(state.currentUser?.uid, state.studentProfile);
            updateStudentAuthUi();
        }, (error) => {
            console.warn("Could not watch student profile.", error);
        });
}

function setSelectedSlot(slotMs) {
    state.selectedSlotMs = slotMs;
    const slotDate = slotMs ? new Date(slotMs) : null;
    state.selectedDateKey = slotDate ? getDateKey(slotDate) : "";
    state.visibleDateKey = state.selectedDateKey || state.visibleDateKey;
    window.selectedDate = slotDate ? getDateKey(slotDate) : "";
    window.selectedTime = slotDate ? getTimeKey(slotDate) : "";

    if (slotDate && els.bookingInfo && els.selectedTimeDisplay) {
        els.bookingInfo.hidden = false;
        els.selectedTimeDisplay.textContent = slotDate.toLocaleString([], {
            dateStyle: "full",
            timeStyle: "short",
            timeZone: getDisplayTimezone(),
        });
        updateBookingSubmitState();
    } else if (els.bookingInfo) {
        els.bookingInfo.hidden = true;
        updateBookingSubmitState();
    }
}

function syncBookingGridSelection() {
    document.querySelectorAll(".slot-btn").forEach((button) => {
        button.classList.toggle("is-selected", Number(button.dataset.slotStart || 0) === Number(state.selectedSlotMs || 0));
    });
    document.querySelectorAll(".booking-day-column").forEach((column) => {
        column.classList.toggle("is-focused", column.dataset.dateKey === state.visibleDateKey);
    });
    updateBookingDayControls();
}

function updateBookingDayControls() {
    if (!state.visibleDateKey) return;
    const timezone = getDisplayTimezone();
    const weekStartDateKey = getScheduleStartDateKey(state.bookingWeekOffset, timezone);
    if (els.bookingDayLabel) {
        els.bookingDayLabel.textContent = formatDateKey(state.visibleDateKey, {
            weekday: "long",
            month: "short",
            day: "numeric",
        });
    }
    if (els.bookingDayPrev) {
        els.bookingDayPrev.disabled = state.bookingWeekOffset === 0 && state.visibleDateKey === weekStartDateKey;
    }
}

function setVisibleBookingDate(dateKey) {
    if (!dateKey) return;
    state.visibleDateKey = dateKey;
    const timezone = getDisplayTimezone();
    const weekStartDateKey = getScheduleStartDateKey(state.bookingWeekOffset, timezone);
    for (let i = 0; i < 7; i += 1) {
        if (addDaysToDateKey(weekStartDateKey, i) === dateKey) {
            syncBookingGridSelection();
            return;
        }
    }
}

async function moveVisibleBookingDay(direction) {
    const timezone = getDisplayTimezone();
    const currentWeekStartKey = getScheduleStartDateKey(state.bookingWeekOffset, timezone);
    const currentKey = state.visibleDateKey || currentWeekStartKey;
    let nextKey = addDaysToDateKey(currentKey, direction);
    const currentWeekEndKey = addDaysToDateKey(currentWeekStartKey, 6);

    if (direction < 0 && nextKey < currentWeekStartKey) {
        if (state.bookingWeekOffset === 0) return;
        state.bookingWeekOffset = Math.max(0, state.bookingWeekOffset - 1);
        const newWeekStartKey = getScheduleStartDateKey(state.bookingWeekOffset, timezone);
        nextKey = addDaysToDateKey(newWeekStartKey, 6);
        state.visibleDateKey = nextKey;
        showBookingCalendarLoading();
        await refreshRuntimeBusyBlocks();
        await renderBookingCalendar();
        return;
    }

    if (direction > 0 && nextKey > currentWeekEndKey) {
        state.bookingWeekOffset += 1;
        const newWeekStartKey = getScheduleStartDateKey(state.bookingWeekOffset, timezone);
        state.visibleDateKey = newWeekStartKey;
        showBookingCalendarLoading();
        await refreshRuntimeBusyBlocks();
        await renderBookingCalendar();
        return;
    }

    setVisibleBookingDate(nextKey);
}

function bookingDeps() {
    return {
        db: window.db,
        bookingSettings: state.bookingSettings,
        runtimeBusyBlocks: state.runtimeBusyBlocks,
        getLocalTimezone,
        getDateKey,
    };
}

async function refreshRuntimeBusyBlocks({ force = false, minDays = 0 } = {}) {
    const daysToFetch = Math.max(8, Number(minDays || 0), (state.bookingWeekOffset + 1) * 7 + 1);
    const requestedDays = Math.min(daysToFetch, 90);
    if (
        !force
        && state.busySyncReady
        && Date.now() - state.busyBlocksFetchedAt < BUSY_BLOCKS_CACHE_MS
        && state.busyBlocksRangeDays >= requestedDays
    ) {
        return state.runtimeBusyBlocks;
    }
    if (state.busyRefreshInFlight) {
        return state.busyRefreshInFlight;
    }
    state.busyRefreshInFlight = refreshRuntimeBusyBlocksNow({ force, minDays }).finally(() => {
        state.busyRefreshInFlight = null;
    });
    return state.busyRefreshInFlight;
}

async function refreshRuntimeBusyBlocksNow({ force = false, minDays = 0 } = {}) {
    const daysToFetch = Math.max(8, Number(minDays || 0), (state.bookingWeekOffset + 1) * 7 + 1);
    const requestedDays = Math.min(daysToFetch, 90);
    if (
        !force
        && state.busySyncReady
        && Date.now() - state.busyBlocksFetchedAt < BUSY_BLOCKS_CACHE_MS
        && state.busyBlocksRangeDays >= requestedDays
    ) {
        return state.runtimeBusyBlocks;
    }
    if (typeof window.fetchBusyBlocksFromAppsScript !== "function") {
        state.runtimeBusyBlocks = [];
        state.busyBlocksRangeDays = 0;
        state.busySyncReady = false;
        state.busySyncMessage = "Calendar sync is not available right now.";
        updateSystemSyncStatusIndicator();
        return;
    }
    try {
        const result = await window.fetchBusyBlocksFromAppsScript({
            days: requestedDays,
            timeZone: getTeacherTimezone(),
            includeTeacherDetails: state.teacherRole === "teacher",
            force,
        });
        state.busySyncReady = !!(result?.success && Array.isArray(result.busyBlocks));
        state.busySyncMessage = state.busySyncReady ? "" : (result?.message || "Could not reach Google Calendar sync.");
        const seenBusyIntervals = new Set();
        state.runtimeBusyBlocks = state.busySyncReady
            ? [...result.busyBlocks]
                .filter((block) => {
                    const key = `${Number(block?.startMs || 0)}:${Number(block?.endMs || 0)}`;
                    if (seenBusyIntervals.has(key)) return false;
                    seenBusyIntervals.add(key);
                    return true;
                })
                .sort((a, b) => Number(a.startMs || 0) - Number(b.startMs || 0))
            : [];
        state.busyBlocksRangeDays = state.busySyncReady ? requestedDays : 0;
        state.busyBlocksFetchedAt = Date.now();
    } catch (err) {
        state.busySyncReady = false;
        state.busySyncMessage = err?.message || "Could not connect to Google Calendar sync.";
        state.runtimeBusyBlocks = [];
        state.busyBlocksRangeDays = 0;
        state.busyBlocksFetchedAt = Date.now();
    }
    updateSystemSyncStatusIndicator();
}

function startGoogleBusyAutoRefresh() {
    if (state.busyRefreshTimer) return;
    state.busyRefreshTimer = window.setInterval(() => {
        if (document.hidden) return;
        const studentScreen = document.getElementById("student-screen");
        if (!studentScreen?.classList.contains("app-screen--active")) return;
        ensureBookingCalendarLoaded({ force: true }).catch(console.error);
    }, GOOGLE_BUSY_REFRESH_MS);
}

function stopGoogleBusyAutoRefresh() {
    if (!state.busyRefreshTimer) return;
    window.clearInterval(state.busyRefreshTimer);
    state.busyRefreshTimer = null;
}

async function refreshTeacherCalendarData({ force = false } = {}) {
    if (!state.teacherUser || state.teacherRole !== "teacher") return;
    if (!force && Date.now() - state.teacherLastCalendarRefreshAt < BUSY_BLOCKS_CACHE_MS) return;
    if (state.teacherCalendarRefreshInFlight) return state.teacherCalendarRefreshInFlight;
    state.teacherCalendarRefreshInFlight = (async () => {
        state.teacherLastCalendarRefreshAt = Date.now();
        await refreshRuntimeBusyBlocks({ force, minDays: 31 });
        await refreshTeacherBookings({ reconcile: false });
        renderTeacherWeekCalendar();
    })().finally(() => { state.teacherCalendarRefreshInFlight = null; });
    return state.teacherCalendarRefreshInFlight;
}

function stopTeacherCalendarAutoRefresh() {
    if (state.teacherCalendarRefreshTimer) window.clearInterval(state.teacherCalendarRefreshTimer);
    state.teacherCalendarRefreshTimer = null;
    if (typeof state.teacherBookingsUnsubscribe === "function") state.teacherBookingsUnsubscribe();
    state.teacherBookingsUnsubscribe = null;
    if (state.teacherBookingsRefreshTimer) window.clearTimeout(state.teacherBookingsRefreshTimer);
    state.teacherBookingsRefreshTimer = null;
    if (state.teacherStudentsRefreshTimer) window.clearTimeout(state.teacherStudentsRefreshTimer);
    state.teacherStudentsRefreshTimer = null;
}

function startTeacherCalendarAutoRefresh() {
    stopTeacherCalendarAutoRefresh();
    if (!state.teacherUser || state.teacherRole !== "teacher") return;
    const refreshIfVisible = (force = false) => {
        const teacherScreen = document.getElementById("teacher-screen");
        if (document.hidden || !teacherScreen?.classList.contains("app-screen--active")) return;
        refreshTeacherCalendarData({ force }).catch((error) => console.warn("Automatic teacher calendar refresh failed.", error));
    };
    state.teacherCalendarRefreshTimer = window.setInterval(() => refreshIfVisible(true), GOOGLE_BUSY_REFRESH_MS);
    let receivedInitialBookingSnapshot = false;
    state.teacherBookingsUnsubscribe = window.db.collection("bookings")
        .where("slot", ">=", Date.now() - 4 * 60 * 60 * 1000)
        .orderBy("slot")
        .limit(150)
        .onSnapshot((snapshot) => {
        const hasCanceledBookingChange = receivedInitialBookingSnapshot && snapshot.docChanges().some((change) => (
            change.type === "modified" && String(change.doc.data()?.status || "").toLowerCase() === "canceled"
        ));
        receivedInitialBookingSnapshot = true;
        if (state.teacherBookingsRefreshTimer) window.clearTimeout(state.teacherBookingsRefreshTimer);
        state.teacherBookingsRefreshTimer = window.setTimeout(() => {
            const teacherScreen = document.getElementById("teacher-screen");
            if (document.hidden || !teacherScreen?.classList.contains("app-screen--active")) return;
            refreshTeacherBookings({ reconcile: false, bookingSnapshot: snapshot })
                .catch((error) => console.warn("Could not render updated teacher bookings.", error));
        }, 400);
        if (state.teacherStudentsRefreshTimer) window.clearTimeout(state.teacherStudentsRefreshTimer);
        // Do not reconcile from a booking snapshot. Reconciliation writes to
        // bookings and would emit another snapshot, creating a quota-heavy loop.
        if (state.activeTeacherTab === "tab-students" && (hasCanceledBookingChange || Date.now() - state.teacherStudentsLastRefreshAt >= 30000)) {
            state.teacherStudentsRefreshTimer = window.setTimeout(() => {
                refreshTeacherStudents().catch((error) => console.warn("Could not refresh student balances after a booking change.", error));
            }, 650);
        }
        }, (error) => console.warn("Teacher booking listener failed.", error));
    refreshIfVisible(true);
}

async function handleTeacherWindowResume() {
    if (state.teacherRole !== "teacher") return;
    try {
        const tzChanged = await syncAutoTeacherTimezoneIfNeeded({ persist: true });
        if (tzChanged) {
            syncTeacherTimezoneUi();
            renderExceptions();
            renderTeacherWeekCalendar();
            await renderBookingCalendar();
        }
    } catch (error) {
        console.warn("Could not auto-sync teacher timezone on resume.", error);
    }
    refreshTeacherCalendarData({ force: true }).catch(console.warn);
}

document.addEventListener("visibilitychange", () => {
    if (!document.hidden && state.teacherRole === "teacher") handleTeacherWindowResume();
});
window.addEventListener("focus", () => {
    if (state.teacherRole === "teacher") handleTeacherWindowResume();
});

async function loadPublicSettings({ force = false } = {}) {
    if (state.publicSettingsLoaded && !force) return;
    if (state.publicSettingsInFlight && !force) {
        await state.publicSettingsInFlight;
        return;
    }
    state.publicSettingsInFlight = (async () => {
        const publicSnap = await window.db.collection("bookingSettings").doc("primary").get();
        const publicData = publicSnap.exists ? (publicSnap.data() || {}) : {};
        state.bookingSettings = ensureBookingSettingsShape({
            ...getDefaultBookingSettings(""),
            ...publicData,
        });
        state.contactSettings = {
            ...createInitialContactSettings(),
            whatsapp: typeof publicData.whatsapp === "string" ? publicData.whatsapp : "",
            email: typeof publicData.contactEmail === "string" ? publicData.contactEmail : "",
            sitePrice: typeof publicData.sitePrice === "string" ? publicData.sitePrice : "",
            classroomMeetingUrl: typeof publicData.classroomMeetingUrl === "string" ? publicData.classroomMeetingUrl : "",
        };
        updateStudentOfferUi();
        window.bookingSettings = state.bookingSettings;
        state.publicSettingsLoaded = true;
    })();
    try {
        await state.publicSettingsInFlight;
    } finally {
        state.publicSettingsInFlight = null;
    }
}

function startPublicProfileListener() {
    if (!window.db || typeof state.publicProfileUnsubscribe === "function") return;
    state.publicProfileUnsubscribe = window.db.collection("teacherProfile").doc("primary").onSnapshot((snap) => {
        if (!snap.exists) return;
        state.profileSettings = { ...createInitialProfileSettings(), ...(snap.data() || {}) };
        renderProfileUi();
        updateStudentOfferUi();
    }, (error) => console.warn("Could not live-update the public lesson rate.", error));
}

function updateStudentOfferUi(...args) { return studentBookingsUiMod?.updateStudentOfferUi(...args); }


function syncResponsiveWelcomeLayout() {
    const container = document.querySelector(".preply-container");
    const main = document.querySelector(".preply-main");
    const sidebar = document.querySelector(".preply-sidebar");
    const reviews = document.getElementById("studentReviewsSection");
    if (!container || !main || !sidebar || !reviews) return;

    const isMobile = window.matchMedia("(max-width: 960px)").matches;
    if (isMobile) {
        if (sidebar.parentElement !== main || sidebar.nextElementSibling !== reviews) {
            main.insertBefore(sidebar, reviews);
        }
        return;
    }

    if (sidebar.parentElement !== container || sidebar.previousElementSibling !== main) {
        container.insertBefore(sidebar, main.nextSibling);
    }
}

function buildPayPalPackageUrl(baseValue, amount) {
    const normalized = normalizePayPalLink(baseValue);
    if (!normalized || !(Number(amount) > 0)) return "";
    const url = new URL(normalized);
    if (url.hostname.toLowerCase() === "paypal.me" || url.hostname.toLowerCase().endsWith(".paypal.me")) {
        url.pathname = `${url.pathname.replace(/\/$/, "")}/${Number(amount).toFixed(2).replace(/\.00$/, "")}`;
    }
    return url.href;
}

async function ensureBookingCalendarLoaded({ force = false } = {}) {
    if (state.bookingCalendarLoaded && !force) return;
    if (state.bookingCalendarInFlight && !force) {
        await state.bookingCalendarInFlight;
        return;
    }
    showBookingCalendarLoading();
    state.bookingCalendarInFlight = (async () => {
        await Promise.all([
            loadPublicSettings({ force }),
            refreshRuntimeBusyBlocks({ force }),
        ]);
        await renderBookingCalendar();
        state.bookingCalendarLoaded = true;
    })();
    try {
        await state.bookingCalendarInFlight;
    } finally {
        state.bookingCalendarInFlight = null;
    }
}

async function renderBookingCalendar(...args) { return studentBookingsUiMod?.renderBookingCalendar(...args); }

function showBookingCalendarLoading(message = "Loading available times...") {
    if (els.bookingWeeklyGrid) {
        els.bookingWeeklyGrid.innerHTML = `<div class="booking-calendar-loading">${escapeHtml(message)}</div>`;
    }
    if (els.bookingEmptyState) {
        els.bookingEmptyState.hidden = true;
    }
}

async function loadBookingStatus(email) {
    if (state.currentUser) {
        await loadStudentBookings();
        return;
    }
    if (els.bookingStatusList) {
        els.bookingStatusList.innerHTML = "<div class=\"small-note\">Sign in to view your private bookings.</div>";
    }
    setStatus(els.bookingStatusMsg, email ? "Sign in with this email to view your bookings." : "");
}


function getUpcomingRelativeTime(slotStart) {
    const diff = slotStart - Date.now();
    if (diff <= 0) return "Live now!";
    const mins = Math.ceil(diff / 60000);
    if (mins < 60) {
        return `In ${mins} minute${mins === 1 ? "" : "s"}`;
    }
    const hours = Math.floor(mins / 60);
    const remainingMins = mins % 60;
    if (hours < 24) {
        if (remainingMins === 0) {
            return `In ${hours} hour${hours === 1 ? "" : "s"}`;
        }
        return `In ${hours} hour${hours === 1 ? "" : "s"}, ${remainingMins} minute${remainingMins === 1 ? "" : "s"}`;
    }
    const days = Math.floor(hours / 24);
    const remainingHours = hours % 24;
    if (remainingHours === 0) {
        return `In ${days} day${days === 1 ? "" : "s"}`;
    }
    return `In ${days} day${days === 1 ? "" : "s"}, ${remainingHours} hour${remainingHours === 1 ? "" : "s"}`;
}

function getLessonEntryLabel(accessState) {
    if (accessState.canEnter) return "Enter classroom";
    if (accessState.reason === "ended") return "Lesson ended";
    const minutes = Math.max(1, Math.ceil(accessState.msUntilOpen / 60000));
    if (minutes < 60) return `Opens in ${minutes} min`;
    const hours = Math.floor(minutes / 60);
    const remainingMinutes = minutes % 60;
    return remainingMinutes ? `Opens in ${hours}h ${remainingMinutes}m` : `Opens in ${hours}h`;
}

function renderUpcomingLessonBanner(...args) { return studentBookingsUiMod?.renderUpcomingLessonBanner(...args); }

async function loadStudentBookings(...args) { return studentBookingsUiMod?.loadStudentBookings(...args); }

const LESSON_FEEDBACK_METRICS = [
    ["reassurance", "Reassurance", "&#9786;"],
    ["clarity", "Clarity"],
    ["progress", "Progress", "&#8635;"],
    ["preparation", "Preparation", "&#9998;"],
];

function getLessonEndMs(booking) {
    return getLessonEndAt(booking);
}

function renderLessonFeedbackStars() {
    document.querySelectorAll("[data-lesson-feedback-metric]").forEach((metricEl) => {
        const metric = metricEl.dataset.lessonFeedbackMetric;
        const starsEl = metricEl.querySelector(".lesson-feedback-stars");
        if (!metric || !starsEl) return;
        const selected = Number(state.lessonFeedbackRatings[metric] || 0);
        starsEl.innerHTML = Array.from({ length: 5 }, (_, index) => {
            const value = index + 1;
            const isSelected = value <= selected;
            return `<button type="button" class="lesson-feedback-star${isSelected ? " is-selected" : ""}" data-feedback-rating="${value}" data-feedback-metric="${escapeHtml(metric)}" aria-label="${value} out of 5" aria-pressed="${value === selected ? "true" : "false"}">${isSelected ? "&#9733;" : "&#9734;"}</button>`;
        }).join("");
    });
}

function hideLessonFeedbackCard() {
    if (!els.lessonFeedbackCard) return;
    els.lessonFeedbackCard.hidden = true;
    if (els.lessonFeedbackReminder && state.pendingLessonFeedbackBooking) {
        els.lessonFeedbackReminder.hidden = false;
    }
}

function openLessonFeedbackCard() {
    if (!els.lessonFeedbackCard || !state.pendingLessonFeedbackBooking) return;
    els.lessonFeedbackCard.hidden = false;
    if (els.lessonFeedbackReminder) els.lessonFeedbackReminder.hidden = true;
    window.setTimeout(() => {
        els.lessonFeedbackClose?.focus();
    }, 0);
}

async function syncLessonFeedbackPrompt(bookings) {
    if (!els.lessonFeedbackCard || !state.currentUser || state.currentRole !== "student" || !window.db) {
        hideLessonFeedbackCard();
        return;
    }
    const eligible = bookings
        .filter((booking) => {
            const status = String(booking.status || "booked").toLowerCase();
            return status !== "canceled" && getLessonEndMs(booking) <= Date.now();
        })
        .sort((a, b) => Number(b.slot || 0) - Number(a.slot || 0));

    for (const booking of eligible.slice(0, 12)) {
        const feedbackSnap = await window.db.collection("lessonFeedback").doc(booking.id).get();
        if (feedbackSnap.exists) continue;
        state.pendingLessonFeedbackBooking = booking;
        if (els.lessonFeedbackBookingId.value !== booking.id) {
            LESSON_FEEDBACK_METRICS.forEach(([key]) => {
                state.lessonFeedbackRatings[key] = 0;
            });
        }
        els.lessonFeedbackBookingId.value = booking.id;
        els.lessonFeedbackLessonLabel.textContent = `Rate your lesson from ${formatSlotTime(booking.slot)}. This does not publish a teacher review.`;
        renderLessonFeedbackStars();
        if (booking.id === state.lessonFeedbackDismissedBookingId) {
            els.lessonFeedbackCard.hidden = true;
            if (els.lessonFeedbackReminder) els.lessonFeedbackReminder.hidden = false;
        } else {
            openLessonFeedbackCard();
        }
        return;
    }
    state.pendingLessonFeedbackBooking = null;
    if (els.lessonFeedbackReminder) els.lessonFeedbackReminder.hidden = true;
    hideLessonFeedbackCard();
}

function buildLessonFeedbackSummary(feedbackRows) {
    const students = new Map();
    feedbackRows.forEach((row) => {
        const studentKey = String(row.studentUid || "").trim();
        if (!studentKey) return;
        if (!students.has(studentKey)) students.set(studentKey, []);
        students.get(studentKey).push(row);
    });
    const studentAverages = Array.from(students.values()).map((studentRows) => {
        const averages = {};
        LESSON_FEEDBACK_METRICS.forEach(([key]) => {
            averages[key] = studentRows.reduce(
                (sum, row) => sum + Number(row.ratings?.[key] || 0),
                0
            ) / studentRows.length;
        });
        return averages;
    });
    const realStudentCount = studentAverages.length;
    const studentCount = LESSON_FEEDBACK_BASELINE.studentCount + realStudentCount;
    const averages = {};
    LESSON_FEEDBACK_METRICS.forEach(([key]) => {
        const baselineTotal = Number(LESSON_FEEDBACK_BASELINE.averages[key] || 0)
            * LESSON_FEEDBACK_BASELINE.studentCount;
        const realStudentsTotal = studentAverages.reduce(
            (sum, studentAverage) => sum + Number(studentAverage[key] || 0),
            0
        );
        averages[key] = (baselineTotal + realStudentsTotal) / studentCount;
    });
    return {
        count: studentCount,
        studentCount,
        realStudentCount,
        lessonCount: feedbackRows.length,
        averages,
    };
}

function renderLessonFeedbackMetricCards(container, summary) {
    if (!container) return;
    const metricIcons = {
        reassurance: "&#9786;",
        clarity: "&#128172;",
        progress: "&#8635;",
        preparation: "&#9998;",
    };
    container.innerHTML = LESSON_FEEDBACK_METRICS.map(([key, label]) => `
        <div class="lesson-rating-metric">
            <div>
                <strong>${summary.count ? Number(summary.averages[key] || 0).toFixed(1) : "--"}</strong>
                <span>${escapeHtml(label)}</span>
            </div>
            <i aria-hidden="true">${metricIcons[key] || "&#9733;"}</i>
        </div>
    `).join("");
}

async function loadPublicLessonFeedbackSummary() {
    if (!window.db || !els.lessonRatingSummary) return;
    if (typeof state.lessonFeedbackSummaryUnsubscribe === "function") {
        state.lessonFeedbackSummaryUnsubscribe();
        state.lessonFeedbackSummaryUnsubscribe = null;
    }
    const renderSummary = (rawSummary = {}) => {
        const studentCount = Math.max(
            LESSON_FEEDBACK_BASELINE.studentCount,
            Number(rawSummary.studentCount || rawSummary.count || 0)
        );
        const averages = rawSummary.averages && studentCount > LESSON_FEEDBACK_BASELINE.studentCount
            ? { ...LESSON_FEEDBACK_BASELINE.averages, ...rawSummary.averages }
            : LESSON_FEEDBACK_BASELINE.averages;
        els.lessonRatingSummary.hidden = false;
        renderLessonFeedbackMetricCards(els.lessonRatingSummaryGrid, {
            count: studentCount,
            averages,
        });
        els.lessonRatingSummaryCount.textContent = `Based on ${studentCount} anonymous student review${studentCount === 1 ? "" : "s"}`;
    };
    renderSummary();
    try {
        const doc = await window.db.collection("lessonFeedbackSummary").doc("public").get();
        renderSummary(doc.exists ? (doc.data() || {}) : {});
    } catch (error) {
        console.warn("Could not load public lesson feedback summary.", error);
    }
}

async function refreshTeacherLessonFeedback(existingSnapshot = null) {
    if (!window.db || !state.teacherUser || state.teacherRole !== "teacher") return;
    const baselineSummary = buildLessonFeedbackSummary([]);
    if (els.teacherLessonFeedbackCount) {
        els.teacherLessonFeedbackCount.textContent = `${baselineSummary.studentCount} students · 0 new lesson ratings`;
    }
    renderLessonFeedbackMetricCards(els.teacherLessonFeedbackMetrics, baselineSummary);
    if (els.teacherLessonFeedbackComments) {
        els.teacherLessonFeedbackComments.innerHTML = `<p class="small-note">Loading private lesson comments...</p>`;
    }
    const snap = existingSnapshot || await window.db.collection("lessonFeedback").orderBy("createdAt", "desc").limit(100).get();
    const rows = snap.docs.map((doc) => ({ id: doc.id, ...(doc.data() || {}) }));
    const summary = buildLessonFeedbackSummary(rows);
    await window.db.collection("lessonFeedbackSummary").doc("public").set({
        count: Math.round(summary.studentCount),
        studentCount: Math.round(summary.studentCount),
        lessonCount: Math.round(summary.lessonCount),
        baselineStudentCount: LESSON_FEEDBACK_BASELINE.studentCount,
        averages: summary.averages,
        updatedAt: Date.now(),
    }, { merge: true });
    if (els.teacherLessonFeedbackCount) {
        els.teacherLessonFeedbackCount.textContent = `${summary.studentCount} students · ${summary.lessonCount} new lesson rating${summary.lessonCount === 1 ? "" : "s"}`;
    }
    renderLessonFeedbackMetricCards(els.teacherLessonFeedbackMetrics, summary);
    if (els.teacherLessonFeedbackComments) {
        const comments = rows.filter((row) => String(row.comment || "").trim());
        els.teacherLessonFeedbackComments.innerHTML = comments.length
            ? comments.slice(0, 20).map((row) => `
                <article class="lesson-feedback-comment">
                    <strong>${escapeHtml(formatSlotTime(row.lessonSlot))}</strong>
                    <p>${escapeHtml(row.comment)}</p>
                </article>
            `).join("")
            : `<p class="small-note">No private lesson comments yet.</p>`;
    }
    state.teacherLessonFeedbackLoaded = true;
}

function stopTeacherLessonFeedbackListener() {
    if (typeof state.teacherLessonFeedbackUnsubscribe === "function") {
        state.teacherLessonFeedbackUnsubscribe();
    }
    state.teacherLessonFeedbackUnsubscribe = null;
    if (state.teacherLessonFeedbackRefreshTimer) {
        window.clearTimeout(state.teacherLessonFeedbackRefreshTimer);
        state.teacherLessonFeedbackRefreshTimer = null;
    }
}

function startTeacherLessonFeedbackListener() {
    stopTeacherLessonFeedbackListener();
    // Feedback is intentionally loaded once when the teacher opens Reviews.
    // It does not need a permanent listener on every teacher-dashboard tab.
}

function stopStudentBookingsListener() {
    if (typeof state.studentBookingsUnsubscribe === "function") {
        state.studentBookingsUnsubscribe();
    }
    state.studentBookingsUnsubscribe = null;
    state.studentBookingsFingerprint = "";
    if (state.studentBookingsRefreshTimer) window.clearTimeout(state.studentBookingsRefreshTimer);
    state.studentBookingsRefreshTimer = null;
}

function startStudentBookingsListener() {
    stopStudentBookingsListener();
    if (!window.db || !state.currentUser || state.currentRole !== "student") return;
    if (state.studentBookingsUid !== state.currentUser.uid) {
        state.studentBookingsUid = state.currentUser.uid;
        state.studentBookingRows = [];
        state.studentHistoryLoaded = false;
    }
    state.studentBookingsUnsubscribe = window.db.collection("bookings")
        .where("studentUid", "==", state.currentUser.uid)
        .where("slot", ">=", Date.now() - 60 * 24 * 60 * 60 * 1000)
        .orderBy("slot", "desc")
        .limit(40)
        .onSnapshot((snapshot) => {
            const fingerprint = snapshot.docs.map((doc) => {
                const booking = doc.data() || {};
                return [doc.id, booking.status, booking.slot, booking.durationMinutes, booking.meetingUrl,
                    booking.studentNotice, booking.consumptionState, booking.reservationState].join("|");
            }).sort().join("::");
            if (fingerprint === state.studentBookingsFingerprint) return;
            state.studentBookingsFingerprint = fingerprint;
            let reserved = 0;
            let pendingLateCancellations = 0;
            snapshot.forEach((doc) => {
                const booking = doc.data() || {};
                if (isUnchargedPaidBooking(booking)) reserved += 1;
                if (isChargeableLateCancellation(booking, STUDENT_CHANGE_CUTOFF_MS) && booking.lessonConsumed !== true && !booking.balanceChargedAt) {
                    pendingLateCancellations += 1;
                }
            });
            state.reservedPaidLessons = reserved;
            state.pendingLateCancellationCount = pendingLateCancellations;
            updateStudentAuthUi();
            if (state.studentBookingsRefreshTimer) window.clearTimeout(state.studentBookingsRefreshTimer);
            state.studentBookingsRefreshTimer = window.setTimeout(async () => {
                try {
                    await Promise.all([loadStudentBookings({ recentSnapshot: snapshot }), renderBookingCalendar()]);
                } catch (error) {
                    console.warn("Could not refresh student bookings after a live change.", error);
                }
            }, 250);
        }, (error) => console.warn("Could not watch student bookings.", error));
}

async function cancelStudentBooking(bookingId) {
    const snap = await window.db.collection("bookings").doc(bookingId).get();
    const booking = snap.data() || {};
    if (booking.studentUid !== state.currentUser?.uid) throw new Error("This booking does not belong to your account.");
    if (String(booking.status || "").toLowerCase() === "canceled") {
        return { calendarDeletePending: booking.calendarDeletePending === true, alreadyCanceled: true };
    }
    const isLateCancel = Number(booking.slot || 0) - Date.now() < STUDENT_CHANGE_CUTOFF_MS;
    const canceledAt = Date.now();
    const cancelBatch = window.db.batch();
    cancelBatch.set(window.db.collection("bookings").doc(bookingId), {
        status: "canceled",
        updatedAt: canceledAt,
        calendarSynced: false,
        calendarDeletePending: true,
        calendarSyncState: CALENDAR_SYNC_STATES.PENDING_DELETE,
        calendarNextRetryAt: canceledAt,
        calendarSyncLastError: "",
        canceledAt,
        canceledBy: "student",
        reservationState: booking.isFreeTrial === true ? "not-required" : (isLateCancel ? "pending-consumption" : "released"),
        history: window.firebase.firestore.FieldValue.arrayUnion({
            at: canceledAt,
            action: "canceled",
            by: "student",
            lateChargeApplies: isLateCancel,
        }),
    }, { merge: true });
    await cancelBatch.commit();

    // Cleanup and notification delivery are deliberately separate from the core
    // cancellation. A stale legacy claim or notification permission must never
    // roll back a valid student cancellation.
    try {
    const cleanupBatch = window.db.batch();
    const publicRef = window.db.collection("publicBookings").doc(bookingId);
    const slotClaimIds = Array.isArray(booking.slotClaimIds) && booking.slotClaimIds.length
        ? booking.slotClaimIds
        : (booking.bookingOperationId ? [getSlotClaimId(booking.slot)] : []);
    const slotClaimRefs = slotClaimIds.map((claimId) => window.db.collection("bookingSlotClaims").doc(claimId));
    const [publicSnap, ...slotClaimSnaps] = await Promise.all([
        publicRef.get(),
        ...slotClaimRefs.map((ref) => ref.get()),
    ]);
    if (publicSnap.exists) {
        cleanupBatch.set(publicRef, { status: "canceled", updatedAt: canceledAt, calendarSynced: false }, { merge: true });
    }
    slotClaimSnaps.forEach((claimSnap) => { if (claimSnap.exists) cleanupBatch.delete(claimSnap.ref); });
    if (booking.reservationClaimId) {
        if (!isLateCancel) {
            const reservationClaimRef = window.db.collection("lessonCreditClaims").doc(booking.reservationClaimId);
            const reservationClaimSnap = await reservationClaimRef.get();
            if (reservationClaimSnap.exists) cleanupBatch.delete(reservationClaimRef);
        }
    } else if (booking.isFreeTrial !== true) {
        const claimSnap = await window.db.collection("lessonCreditClaims")
            .where("studentUid", "==", booking.studentUid)
            .where("bookingId", "==", bookingId)
            .limit(5)
            .get();
        if (!isLateCancel) claimSnap.forEach((doc) => cleanupBatch.delete(doc.ref));
    }
    if (booking.isFreeTrial === true && booking.studentUid) {
        cleanupBatch.set(window.db.collection("users").doc(booking.studentUid), {
            trialUsed: false,
            trialUsedAt: window.firebase.firestore.FieldValue.delete(),
            updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        const trialClaimRef = window.db.collection("trialClaims").doc(booking.studentUid);
        const trialClaimSnap = await trialClaimRef.get();
        if (trialClaimSnap.exists) cleanupBatch.delete(trialClaimRef);
    }
    await cleanupBatch.commit();
    } catch (error) {
        console.warn("Cancellation cleanup will be retried by reconciliation.", error);
    }
    try {
        const notificationBatch = window.db.batch();
        const cancellationJobs = createEventNotificationJobs(
            notificationBatch, bookingId, booking, "cancellation", canceledAt, "student",
            { notifyTeacher: true, notifyStudent: false }
        );
        notificationBatch.set(window.db.collection("bookings").doc(bookingId), notificationSummaryFields(cancellationJobs.teacherJob, cancellationJobs.studentJob, canceledAt), { merge: true });
        await notificationBatch.commit();
    } catch (error) {
        console.warn("Cancellation saved, but its notification job could not be queued.", error);
    }
    let calendarDeletePending = true;
    if ((booking.googleCalendarEventId || bookingId) && typeof window.deleteBookingViaAppsScript === "function") {
        const result = await window.deleteBookingViaAppsScript({
            eventId: booking.googleCalendarEventId,
            bookingId,
            slot: booking.slot || 0,
            durationMinutes: booking.slotMinutes || state.bookingSettings.slotMinutes || 50,
            timeZone: booking.timezone || getTeacherTimezone(),
            teacherEmail: (state.contactSettings?.email || "").trim(),
            name: booking.name || getStudentName(),
            email: booking.email || state.currentUser?.email || "",
            phone: booking.phone || getStudentPhone(),
            notes: booking.notes || "",
            canceledBy: "Student",
        });
        if (result?.success !== false || isAlreadyDeletedCalendarEvent(result)) {
            calendarDeletePending = false;
        }
    }
    if (!calendarDeletePending) {
        await window.db.collection("bookings").doc(bookingId).set({
            calendarDeletePending: false,
            calendarSyncState: CALENDAR_SYNC_STATES.EXTERNALLY_DELETED,
            calendarLastSyncedAt: Date.now(),
            calendarNextRetryAt: 0,
            updatedAt: Date.now(),
        }, { merge: true });
    }
    return { calendarDeletePending };
}

async function rescheduleStudentBooking(bookingId, newSlot) {
    const snap = await window.db.collection("bookings").doc(bookingId).get();
    const booking = snap.data() || {};
    if (booking.studentUid !== state.currentUser?.uid) throw new Error("This booking does not belong to your account.");
    if (Number(booking.slot || 0) - Date.now() < STUDENT_CHANGE_CUTOFF_MS) {
        throw new Error("You cannot reschedule less than 12 hours before the lesson.");
    }
    const conflict = await findBookingConflict(newSlot, bookingDeps(), { excludeBookingId: bookingId });
    if (conflict) throw new Error("That time is no longer available.");
    const moveResult = await moveCalendarBooking(bookingId, booking, newSlot);
    const changedAt = Date.now();
    try {
        const batch = window.db.batch();
        batch.set(window.db.collection("bookings").doc(bookingId), {
            slot: newSlot,
            status: "rescheduled",
            updatedAt: changedAt,
            calendarSynced: moveResult.retryPending !== true,
            calendarSyncState: moveResult.retryPending === true ? CALENDAR_SYNC_STATES.PENDING_UPDATE : CALENDAR_SYNC_STATES.SYNCED,
            calendarLastSyncedAt: moveResult.retryPending === true ? Number(booking.calendarLastSyncedAt || 0) : changedAt,
            calendarLastCheckedAt: changedAt,
            calendarSyncLastError: moveResult.retryPending === true ? String(moveResult.message || "Calendar update pending.").slice(0, 1000) : "",
            calendarNextRetryAt: moveResult.retryPending === true ? changedAt : 0,
            googleCalendarEventId: moveResult.eventId || booking.googleCalendarEventId || null,
            meetingUrl: moveResult.meetingUrl || booking.meetingUrl || "",
            rescheduledFrom: booking.slot,
            rescheduledAt: changedAt,
            history: window.firebase.firestore.FieldValue.arrayUnion({
                at: changedAt,
                action: "rescheduled",
                by: "student",
                from: booking.slot,
                to: newSlot,
            }),
        }, { merge: true });
        batch.set(window.db.collection("publicBookings").doc(bookingId), {
            slot: newSlot,
            status: "rescheduled",
            updatedAt: changedAt,
            calendarSynced: moveResult.retryPending !== true,
            rescheduledFrom: booking.slot,
            rescheduledAt: changedAt,
        }, { merge: true });
        const notificationJobs = createEventNotificationJobs(batch, bookingId, booking, "reschedule", changedAt, "student");
        batch.set(window.db.collection("bookings").doc(bookingId), notificationSummaryFields(notificationJobs.teacherJob, notificationJobs.studentJob, changedAt), { merge: true });
        if (booking.bookingOperationId) {
            const oldClaimIds = Array.isArray(booking.slotClaimIds) && booking.slotClaimIds.length
                ? booking.slotClaimIds
                : [getSlotClaimId(booking.slot)];
            const newClaimIds = [
                getSlotClaimId(newSlot),
                ...getBookingIntervalClaimIds(newSlot, booking.durationMinutes || booking.slotMinutes || 50),
            ];
            oldClaimIds.filter((claimId) => !newClaimIds.includes(claimId))
                .forEach((claimId) => batch.delete(window.db.collection("bookingSlotClaims").doc(claimId)));
            newClaimIds.filter((claimId) => !oldClaimIds.includes(claimId))
                .forEach((claimId) => batch.set(window.db.collection("bookingSlotClaims").doc(claimId), {
                bookingId,
                studentUid: booking.studentUid,
                slot: newSlot,
                endAt: newSlot + Number(booking.durationMinutes || booking.slotMinutes || 50) * 60000,
                claimType: claimId.startsWith("interval_") ? "interval" : "anchor",
                createdAt: changedAt,
                }));
            batch.set(window.db.collection("bookings").doc(bookingId), {
                slotClaimIds: newClaimIds,
                consumeAfter: newSlot + Number(booking.durationMinutes || booking.slotMinutes || 50) * 60000,
            }, { merge: true });
        }
        await batch.commit();
    } catch (error) {
        const rolledBack = moveResult.retryPending === true
            ? true
            : await rollbackCalendarMove(bookingId, booking, newSlot, moveResult);
        if (!rolledBack) await markCalendarReconciliationNeeded(bookingId, error);
        throw error;
    }
}

async function deleteCalendarEventForBooking(bookingId, booking) {
    if (typeof window.deleteBookingViaAppsScript !== "function") {
        return { success: false, message: "Apps Script is not available." };
    }
    return window.deleteBookingViaAppsScript({
        eventId: booking.googleCalendarEventId || "",
        bookingId,
        slot: booking.slot || 0,
    });
}

async function moveCalendarBooking(bookingId, booking, newSlot, durationMinutes = 0) {
    if (typeof window.rescheduleBookingViaAppsScript !== "function") {
        throw new Error("Calendar rescheduling is not available.");
    }
    const result = await window.rescheduleBookingViaAppsScript({
        bookingId,
        eventId: booking.googleCalendarEventId || "",
        oldSlot: Number(booking.slot || 0),
        newSlot: Number(newSlot || 0),
        ...(durationMinutes ? { durationMinutes } : {}),
    });
    if (result?.success === false) {
        const message = normalizeAppsScriptStudentError(result, "Could not reschedule the Google Calendar event.");
        if (/no longer available|already (taken|booked)|occupied|conflict/i.test(String(result.message || message))) {
            throw new Error(message);
        }
        return { success: false, retryPending: true, message };
    }
    return result || { success: true };
}

async function resizeTeacherBooking(bookingId, booking, durationMinutes) {
    const oldDuration = Number(booking.durationMinutes || booking.slotMinutes || state.bookingSettings?.slotMinutes || 50);
    const moveResult = await moveCalendarBooking(bookingId, booking, Number(booking.slot || 0), durationMinutes);
    try {
        await resizeBookingDuration({
            db: window.db,
            firebase: window.firebase,
            bookingId,
            booking,
            durationMinutes,
        });
        if (moveResult.retryPending === true) {
            const failedAt = Date.now();
            await window.db.collection("bookings").doc(bookingId).set({
                calendarSynced: false,
                calendarSyncState: CALENDAR_SYNC_STATES.PENDING_UPDATE,
                calendarSyncLastAttemptAt: failedAt,
                calendarNextRetryAt: failedAt,
                calendarSyncLastError: String(moveResult.message || "Calendar duration update pending.").slice(0, 1000),
                updatedAt: failedAt,
            }, { merge: true });
        }
    } catch (error) {
        if (moveResult.retryPending !== true) {
            await moveCalendarBooking(
                bookingId,
                { ...booking, googleCalendarEventId: moveResult.eventId || booking.googleCalendarEventId },
                Number(booking.slot || 0),
                oldDuration
            ).catch(console.error);
        }
        throw error;
    }
}

async function rollbackCalendarMove(bookingId, booking, movedSlot, moveResult) {
    if (typeof window.rescheduleBookingViaAppsScript !== "function") return false;
    try {
        const result = await window.rescheduleBookingViaAppsScript({
            bookingId,
            eventId: moveResult?.eventId || booking.googleCalendarEventId || "",
            oldSlot: Number(movedSlot || 0),
            newSlot: Number(booking.slot || 0),
        });
        return result?.success !== false;
    } catch (rollbackError) {
        console.error("Could not roll back Google Calendar reschedule.", rollbackError);
        return false;
    }
}

async function markCalendarReconciliationNeeded(bookingId, error) {
    const failedAt = Date.now();
    await window.db.collection("bookings").doc(bookingId).set({
        calendarSyncState: CALENDAR_SYNC_STATES.EXTERNALLY_MODIFIED,
        calendarSynced: false,
        calendarSyncLastAttemptAt: failedAt,
        calendarNextRetryAt: failedAt,
        calendarSyncLastError: String(error?.message || error || "Calendar and Firestore update diverged.").slice(0, 1000),
        updatedAt: failedAt,
    }, { merge: true }).catch((metadataError) => console.error("Could not mark Calendar reconciliation state.", metadataError));
}

async function rescheduleTeacherBooking(bookingId, booking, newSlot) {
    const conflict = await findTeacherLessonConflict(
        newSlot,
        Number(booking.durationMinutes || booking.slotMinutes || state.bookingSettings?.slotMinutes || 50),
        bookingId
    );
    if (conflict) throw new Error("Another student lesson already occupies that time.");
    const moveResult = await moveCalendarBooking(bookingId, booking, newSlot);
    try {
        await rescheduleBooking({
            db: window.db,
            firebase: window.firebase,
            bookingId,
            booking,
            newSlot,
            calendarSynced: moveResult.retryPending !== true,
            googleCalendarEventId: moveResult.eventId || booking.googleCalendarEventId || null,
            meetingUrl: moveResult.meetingUrl || booking.meetingUrl || "",
            teacherEmail: state.contactSettings?.email || "",
        });
    } catch (error) {
        const rolledBack = moveResult.retryPending === true
            ? true
            : await rollbackCalendarMove(bookingId, booking, newSlot, moveResult);
        if (!rolledBack) await markCalendarReconciliationNeeded(bookingId, error);
        throw error;
    }
    return moveResult;
}

async function findTeacherLessonConflict(slot, durationMinutes, excludeBookingId = null) {
    const booked = await getBookedSlotsMap(
        slot,
        slot + durationMinutes * 60000,
        bookingDeps()
    );
    const end = slot + durationMinutes * 60000;
    return Array.from(booked.values()).find((booking) => (
        booking.id !== excludeBookingId
        && slot < Number(booking.end || 0)
        && end > Number(booking.start || 0)
    )) || null;
}

function offerTeacherCalendarUndo(bookingId, previousSlot) {
    document.getElementById("teacherCalendarUndo")?.remove();
    const undo = document.createElement("div");
    undo.id = "teacherCalendarUndo";
    undo.className = "teacher-calendar-undo";
    undo.innerHTML = `
        <span>Lesson moved successfully.</span>
        <button type="button">Undo</button>
        <i aria-hidden="true"></i>
    `;
    document.body.appendChild(undo);
    const removeUndo = () => undo.remove();
    const timeoutId = window.setTimeout(removeUndo, 10000);
    undo.querySelector("button")?.addEventListener("click", async () => {
        window.clearTimeout(timeoutId);
        const currentBooking = state.bookingCache instanceof Map ? state.bookingCache.get(bookingId) : null;
        if (!currentBooking) {
            removeUndo();
            return;
        }
        try {
            undo.classList.add("is-working");
            await rescheduleTeacherBooking(bookingId, currentBooking, previousSlot);
            await refreshRuntimeBusyBlocks({ force: true });
            await refreshTeacherBookings();
            await renderBookingCalendar();
            setStatus(els.teacherBookingMsg, "Lesson move undone.", "success");
        } catch (error) {
            setStatus(els.teacherBookingMsg, error.message || "Could not undo the move.", "error");
        } finally {
            removeUndo();
        }
    });
}

function showTeacherBookingDetails(...args) { return teacherCalendarMod?.showTeacherBookingDetails(...args); }

function resetRescheduleModal() {
    state.rescheduleModal = {
        role: "",
        bookingId: "",
        booking: null,
        weekOffset: 0,
        selectedSlot: 0,
        allowCustom: false,
    };
    if (els.rescheduleGrid) els.rescheduleGrid.innerHTML = "";
    if (els.rescheduleMsg) setStatus(els.rescheduleMsg, "");
    if (els.rescheduleCustomDate) els.rescheduleCustomDate.value = "";
    if (els.rescheduleCustomTime) els.rescheduleCustomTime.value = "";
}

function closeRescheduleModal() {
    els.rescheduleModal?.classList.remove("modal--open");
    resetRescheduleModal();
}

function setRescheduleSelectedSlot(slotMs) {
    state.rescheduleModal.selectedSlot = Number(slotMs || 0);
    document.querySelectorAll("[data-reschedule-slot]").forEach((button) => {
        button.classList.toggle("is-selected", Number(button.dataset.rescheduleSlot || 0) === state.rescheduleModal.selectedSlot);
    });
    if (state.rescheduleModal.selectedSlot) {
        if (els.rescheduleCustomDate) els.rescheduleCustomDate.value = "";
        if (els.rescheduleCustomTime) els.rescheduleCustomTime.value = "";
    }
}

async function renderRescheduleModalSlots(...args) { return studentBookingsUiMod?.renderRescheduleModalSlots(...args); }

async function openRescheduleModal({ role, bookingId, booking = null, allowCustom = false }) {
    if (!bookingId) return;
    let resolvedBooking = booking;
    if (!resolvedBooking) {
        const snap = await window.db.collection("bookings").doc(bookingId).get();
        resolvedBooking = { id: snap.id, ...(snap.data() || {}) };
    }
    state.rescheduleModal = {
        role,
        bookingId,
        booking: resolvedBooking,
        weekOffset: 0,
        selectedSlot: 0,
        allowCustom,
    };
    if (els.rescheduleModalHint) {
        els.rescheduleModalHint.textContent = allowCustom
            ? "Teacher access: choose a suggested time or enter any free future date and time, including within 12 hours."
            : "Choose an available teacher time.";
    }
    if (els.rescheduleCustomFields) {
        els.rescheduleCustomFields.hidden = !allowCustom;
    }
    els.rescheduleModal?.classList.add("modal--open");
    await renderRescheduleModalSlots();
}

async function createCalendarEventForBooking(bookingId, booking, slot) {
    if (typeof window.createBookingViaAppsScript !== "function") {
        return { success: false, message: "Apps Script is not available." };
    }
    return window.createBookingViaAppsScript({
        bookingId,
        slot,
        durationMinutes: booking.durationMinutes || booking.slotMinutes || state.bookingSettings.slotMinutes || 50,
        timeZone: getTeacherTimezone(),
        teacherEmail: (state.contactSettings?.email || "").trim(),
        name: booking.name || "Student",
        email: booking.email || "",
        phone: booking.phone || "",
        notes: booking.notes || "",
        studentTimeZone: booking.studentTimeZone || getLocalTimezone(),
        studentLocale: booking.studentLocale || navigator.language || "",
    });
}

function getWeeklyRecurringSlot(slot, weekNumber, timezone) {
    const parts = getZonedParts(new Date(slot), timezone);
    const dateKey = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
    const recurringDateKey = addDaysToDateKey(dateKey, weekNumber * 7);
    const [year, month, day] = recurringDateKey.split("-").map(Number);
    return zonedDateTimeToUtcMs(timezone, year, month, day, parts.hour, parts.minute);
}

async function commitTeacherBookingWithClaims(bookingRef, bookingData, publicBookingData) {
    const slot = Number(bookingData.slot || 0);
    const durationMinutes = Number(bookingData.durationMinutes || bookingData.slotMinutes || 50);
    const claimIds = [getSlotClaimId(slot), ...getBookingIntervalClaimIds(slot, durationMinutes)];
    const legacyReservationSnap = bookingData.studentUid
        ? await window.db.collection("bookings").where("studentUid", "==", bookingData.studentUid).limit(200).get()
        : null;
    const legacyReservations = legacyReservationSnap
        ? legacyReservationSnap.docs
            .map((doc) => ({ id: doc.id, ...(doc.data() || {}) }))
            .filter((booking) => isUnchargedPaidBooking(booking) && !booking.reservationClaimId)
            .sort((a, b) => Number(a.createdAt || a.slot || 0) - Number(b.createdAt || b.slot || 0))
        : [];
    await window.db.runTransaction(async (transaction) => {
        const userRef = window.db.collection("users").doc(bookingData.studentUid || "missing-student");
        const userSnap = await transaction.get(userRef);
        if (!userSnap.exists) throw new Error("Student account was not found.");
        const claimRefs = claimIds.map((id) => window.db.collection("bookingSlotClaims").doc(id));
        const claimSnaps = [];
        for (const ref of claimRefs) claimSnaps.push(await transaction.get(ref));
        if (claimSnaps.some((snap) => snap.exists)) {
            throw new Error("That time overlaps another platform lesson.");
        }
        const student = userSnap.data() || {};
        const allowOverdraft = student.allowOverdraft === true;
        const totalCredits = Math.min(500, Math.max(0, Math.floor(Number(student.lessonCredits || 0))));
        let reservationClaimRef = null;
        let reservedCreditUnit = 0;
        if (!allowOverdraft) {
            const creditRefs = Array.from({ length: totalCredits }, (_, index) => (
                window.db.collection("lessonCreditClaims").doc(getCreditClaimId(bookingData.studentUid, index + 1))
            ));
            const creditSnaps = [];
            for (const ref of creditRefs) creditSnaps.push(await transaction.get(ref));
            const occupiedUnits = new Set();
            creditSnaps.forEach((snap, index) => { if (snap.exists) occupiedUnits.add(index + 1); });
            legacyReservations.forEach((legacyBooking) => {
                const alreadyClaimed = creditSnaps.some((snap) => snap.exists && snap.data()?.bookingId === legacyBooking.id);
                if (alreadyClaimed) return;
                const legacyIndex = creditRefs.findIndex((ref, index) => !occupiedUnits.has(index + 1));
                if (legacyIndex < 0) return;
                const legacyUnit = legacyIndex + 1;
                occupiedUnits.add(legacyUnit);
                transaction.set(creditRefs[legacyIndex], {
                    bookingId: legacyBooking.id,
                    studentUid: bookingData.studentUid,
                    unit: legacyUnit,
                    slot: Number(legacyBooking.slot || 0),
                    state: "reserved",
                    source: "teacher-legacy-repair",
                    migratedFromLegacy: true,
                    createdAt: Number(legacyBooking.createdAt || Date.now()),
                });
            });
            const freeIndex = creditRefs.findIndex((ref, index) => !occupiedUnits.has(index + 1));
            if (freeIndex < 0) throw new Error("This student has no available lesson credit.");
            reservationClaimRef = creditRefs[freeIndex];
            reservedCreditUnit = freeIndex + 1;
        }
        const now = Date.now();
        const safeBooking = {
            ...bookingData,
            slotClaimIds: claimIds,
            consumeAfter: slot + durationMinutes * 60000,
            reservationState: allowOverdraft ? "overdraft" : "active",
            reservationClaimId: reservationClaimRef?.id || "",
            reservedCreditUnit,
            ...buildPendingCalendarState("create", bookingData, now),
        };
        const notificationJobs = createBookingNotificationJobs(transaction, bookingRef.id, safeBooking, { notifyTeacher: false });
        Object.assign(safeBooking, notificationSummaryFields(notificationJobs.teacherJob, notificationJobs.studentJob, safeBooking.createdAt || now));
        transaction.set(bookingRef, safeBooking);
        transaction.set(window.db.collection("publicBookings").doc(bookingRef.id), {
            ...publicBookingData,
            calendarSynced: false,
        });
        claimRefs.forEach((claimRef) => transaction.set(claimRef, {
            bookingId: bookingRef.id,
            studentUid: bookingData.studentUid || "",
            slot,
            endAt: slot + durationMinutes * 60000,
            claimType: claimRef.id.startsWith("interval_") ? "interval" : "anchor",
            createdAt: now,
        }));
        if (reservationClaimRef) {
            transaction.set(reservationClaimRef, {
                bookingId: bookingRef.id,
                studentUid: bookingData.studentUid,
                unit: reservedCreditUnit,
                slot,
                state: "reserved",
                source: "teacher",
                createdAt: now,
            });
        }
    });
}

async function createWeeklyRecurringLessons(...args) { return teacherCalendarMod?.createWeeklyRecurringLessons(...args); }

async function createTeacherLessonForStudent(...args) { return teacherCalendarMod?.createTeacherLessonForStudent(...args); }

function getTeacherSchedulingStudents() {
    const byId = new Map();
    const students = Array.isArray(state.studentsCache) ? state.studentsCache : [];
    students.forEach((student) => {
        const id = student.id || student.uid || student.studentUid;
        if (id) byId.set(id, { ...student, id });
    });
    if (state.studentCache instanceof Map) {
        state.studentCache.forEach((student, id) => {
            byId.set(id, { ...(byId.get(id) || {}), ...student, id });
        });
    }
    return Array.from(byId.values()).sort((a, b) => (
        String(a.name || a.email || "").localeCompare(String(b.name || b.email || ""))
    ));
}

async function loadTeacherSchedulingStudents() {
    try {
        if (typeof refreshTeacherStudents === "function") {
            await refreshTeacherStudents();
        }
    } catch (err) {
        console.warn("Could not refresh teacher students list.", err);
    }
    let list = getTeacherSchedulingStudents();
    if (!list.length && window.db) {
        try {
            const snap = await window.db.collection("users").where("role", "==", "student").get();
            list = snap.docs
                .map((doc) => ({ id: doc.id, ...(doc.data() || {}) }))
                .sort((a, b) => String(a.name || a.email || "").localeCompare(String(b.name || b.email || "")));
        } catch (err) {
            console.warn("Could not load students directly for scheduling.", err);
        }
    }
    return list;
}

function openTeacherCalendarCreateModal(...args) { return teacherCalendarMod?.openTeacherCalendarCreateModal(...args); }

let currentClassroomBooking = null;
let classroomTimerInterval = null;
let classroomTimeRemaining = 50 * 60;
let classroomTimerRunning = false;
let wbCanvas = null;
let wbCtx = null;
let wbIsDrawing = false;
let wbCurrentColor = "#0f172a";
let wbCurrentTool = "pen"; // "pen", "highlighter", "eraser"
let wbUnsubscribe = null;

function setWhiteboardColor(color) {
    wbCurrentColor = color;
}

function setWhiteboardTool(tool) {
    wbCurrentTool = tool;
}

function initWhiteboard() {
    wbCanvas = document.getElementById("classroomWhiteboard");
    if (!wbCanvas) return;
    wbCtx = wbCanvas.getContext("2d");

    // Resize canvas to match display size
    const rect = wbCanvas.parentElement.getBoundingClientRect();
    wbCanvas.width = rect.width || 400;
    wbCanvas.height = rect.height || 300;

    wbCtx.lineCap = "round";
    wbCtx.lineJoin = "round";

    function getCoords(e) {
        const r = wbCanvas.getBoundingClientRect();
        const clientX = e.touches ? e.touches[0].clientX : e.clientX;
        const clientY = e.touches ? e.touches[0].clientY : e.clientY;
        return {
            x: clientX - r.left,
            y: clientY - r.top
        };
    }

    function startDraw(e) {
        wbIsDrawing = true;
        const coords = getCoords(e);
        wbCtx.beginPath();
        wbCtx.moveTo(coords.x, coords.y);
    }

    function draw(e) {
        if (!wbIsDrawing) return;
        e.preventDefault();
        const coords = getCoords(e);

        if (wbCurrentTool === "eraser") {
            wbCtx.strokeStyle = "#ffffff";
            wbCtx.lineWidth = 20;
        } else if (wbCurrentTool === "highlighter") {
            wbCtx.strokeStyle = "rgba(254, 240, 138, 0.4)";
            wbCtx.lineWidth = 18;
        } else {
            wbCtx.strokeStyle = wbCurrentColor;
            wbCtx.lineWidth = 3;
        }

        wbCtx.lineTo(coords.x, coords.y);
        wbCtx.stroke();
    }

    function stopDraw() {
        if (!wbIsDrawing) return;
        wbIsDrawing = false;
        wbCtx.closePath();
        saveWhiteboardToCloud();
    }

    wbCanvas.onmousedown = startDraw;
    wbCanvas.onmousemove = draw;
    wbCanvas.onmouseup = stopDraw;
    wbCanvas.onmouseleave = stopDraw;

    wbCanvas.ontouchstart = startDraw;
    wbCanvas.ontouchmove = draw;
    wbCanvas.ontouchend = stopDraw;
}

function clearWhiteboard() {
    if (!wbCtx || !wbCanvas) return;
    wbCtx.clearRect(0, 0, wbCanvas.width, wbCanvas.height);
    saveWhiteboardToCloud();
}

async function saveWhiteboardToCloud() {
    // The built-in board is retired; lessons open directly in Google Meet.
    return;
}

function listenWhiteboardFromCloud(bookingId) {
    // No Firestore listener is created for the retired classroom board.
    return bookingId;
}

async function recoverClassroomMeetingUrl(booking) {
    if (!booking?.id || !booking?.slot || typeof window.createBookingViaAppsScript !== "function") return "";
    const result = await window.createBookingViaAppsScript({
        bookingId: booking.id,
        slot: booking.slot,
        durationMinutes: booking.durationMinutes || booking.slotMinutes || state.bookingSettings?.slotMinutes || 50,
        timeZone: booking.timezone || state.bookingSettings?.timezone || getLocalTimezone(),
        name: booking.name || "",
        email: booking.email || "",
        phone: booking.phone || "",
        notes: booking.notes || "",
    });
    const meetingUrl = normalizeMeetingUrl(result?.meetingUrl);
    if (!result?.success || !meetingUrl) return "";
    if (window.db) {
        await window.db.collection("bookings").doc(booking.id).set({
            calendarSynced: true,
            calendarSyncState: CALENDAR_SYNC_STATES.SYNCED,
            calendarLastSyncedAt: Date.now(),
            calendarLastCheckedAt: Date.now(),
            calendarNextRetryAt: 0,
            calendarSyncLastError: "",
            googleCalendarEventId: result.eventId || booking.googleCalendarEventId || null,
            meetingUrl,
            updatedAt: Date.now(),
            history: window.firebase.firestore.FieldValue.arrayUnion({
                at: Date.now(),
                action: "meeting-link-recovered",
                by: "system",
            }),
        }, { merge: true });
    }
    booking.meetingUrl = meetingUrl;
    return meetingUrl;
}

async function openClassroomDirectly(booking, reservedTab = null) {
    const accessState = getLessonAccessState(booking?.slot, Date.now(), {
        lessonMinutes: Number(booking?.durationMinutes || booking?.slotMinutes || 50),
    });
    if (!accessState.canEnter) {
        reservedTab?.close();
        const message = accessState.reason === "too-early"
            ? `The classroom opens 15 minutes before the lesson. ${getLessonEntryLabel(accessState)}.`
            : "This lesson classroom is no longer available.";
        showAppToast(message, "warning");
        return;
    }
    let url = getClassroomMeetingUrl(booking);
    // Open synchronously from the click gesture. Navigating an already-open tab
    // remains allowed after an async Firestore/Calendar lookup.
    const lessonTab = reservedTab || window.open("about:blank", "_blank");
    if (!lessonTab) {
        showAppToast("Your browser blocked the lesson tab. Allow pop-ups for this site, then click Join Lesson again.", "warning");
        return;
    }
    lessonTab.opener = null;
    if (!url) {
        setAppLoading(true, "Preparing your Google Meet room...");
        try {
            url = await recoverClassroomMeetingUrl(booking);
        } finally {
            setAppLoading(false);
        }
        if (!url) {
            lessonTab.close();
            showAppToast("The Google Meet room could not be prepared. Ask the teacher to sync this booking from the calendar settings.", "error");
            return;
        }
    }
    lessonTab.location.replace(url);
}

function closeClassroomModal() {
    const modal = document.getElementById("classroomModal");
    const container = document.getElementById("classroomVideoContainer");
    if (modal) modal.classList.remove("modal--open");
    if (container) container.innerHTML = "";
    if (classroomTimerInterval) clearInterval(classroomTimerInterval);
    if (wbUnsubscribe) wbUnsubscribe();
    classroomTimerRunning = false;
}

function autoStartClassroomTimer() {
    if (classroomTimerInterval) clearInterval(classroomTimerInterval);
    classroomTimeRemaining = Math.max(1, Number(currentClassroomBooking?.durationMinutes || currentClassroomBooking?.slotMinutes || 50)) * 60;
    classroomTimerRunning = true;
    updateClassroomTimerDisplay();

    classroomTimerInterval = setInterval(() => {
        if (classroomTimeRemaining > 0) {
            classroomTimeRemaining -= 1;
            updateClassroomTimerDisplay();
        } else {
            clearInterval(classroomTimerInterval);
            classroomTimerRunning = false;
            handleAutomaticLessonCompletion();
        }
    }, 1000);
}

async function handleAutomaticLessonCompletion() {
    const badge = document.getElementById("classroomAutoStatusBadge");
    if (badge) {
        badge.textContent = "✅ Lesson Completed Automatically!";
        badge.style.background = "#059669";
        badge.style.color = "#ffffff";
    }

    if (currentClassroomBooking && currentClassroomBooking.id) {
        try {
            await markBookingCompleted(currentClassroomBooking.id, currentClassroomBooking);
            const statusMsg = document.getElementById("classroomStatusMsg");
            if (statusMsg) setStatus(statusMsg, "🎉 Lesson finished! Auto-marked completed and +1 hour added to profile stats.", "success");
        } catch (e) {
            console.error("Auto-completion error:", e);
        }
    }
}

function updateClassroomTimerDisplay() {
    const timerDisplay = document.getElementById("classroomTimerDisplay");
    if (!timerDisplay) return;
    const mins = Math.floor(classroomTimeRemaining / 60);
    const secs = classroomTimeRemaining % 60;
    timerDisplay.textContent = `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function sendWhatsAppReminder(booking) {
    const phone = (booking.phone || state.contactSettings.whatsapp || "").replace(/[^\d+]/g, "");
    const studentName = booking.name || "Student";
    const lessonTime = booking.slot ? formatSlotTime(booking.slot) : "soon";
    const text = `Hello ${studentName}! 👋\nThis is a reminder for your Arabic lesson with Teacher Jaffer starting in 15 minutes at ${lessonTime}.\nInteractive Classroom Link:\n${window.location.origin}`;

    let url = "";
    if (phone && (phone.startsWith("+") || phone.length >= 9)) {
        url = `https://wa.me/${phone.replace("+", "")}?text=${encodeURIComponent(text)}`;
    } else {
        url = `https://wa.me/?text=${encodeURIComponent(text)}`;
    }
    window.open(url, "_blank", "noopener,noreferrer");
}

async function markBookingCompleted(bookingId, booking) {
    if (!window.db) return;
    const completedAt = Date.now();
    await window.db.collection("bookings").doc(bookingId).set({
        status: "completed",
        completedAt,
        consumptionDueAt: completedAt,
        consumptionState: booking?.isFreeTrial === true ? "not-required" : "pending",
        updatedAt: completedAt
    }, { merge: true });

    await window.db.collection("publicBookings").doc(bookingId).set({
        status: "completed",
        updatedAt: completedAt
    }, { merge: true });

    // Auto-increment hours taught in profile settings
    const currentHoursText = state.profileSettings?.hoursTaught || "1,200+";
    const currentHoursNum = parseInt(currentHoursText.replace(/[^\d]/g, ""), 10) || 1200;
    const newHoursNum = currentHoursNum + 1;
    const hasPlus = currentHoursText.includes("+");
    const newHoursText = `${newHoursNum.toLocaleString()}${hasPlus ? "+" : ""}`;

    state.profileSettings.hoursTaught = newHoursText;
    saveLocalProfileSettings("teacher_profile_v1", state.profileSettings);
    await saveCloudProfileSettings(window.db, state.profileSettings);
    renderProfileUi();
    await reconcileStudentBalances([bookingId]);
}

function wireStudentActions(...args) { return studentActionsMod?.wireStudentActions(...args); }

function renderTeacherDays() {
    if (!els.teacherDaysGrid) return;
    els.teacherDaysGrid.innerHTML = "";
    DAY_KEYS.forEach((day) => {
        const item = state.bookingSettings.days[day] || { enabled: false, start: "09:00", end: "17:00" };
        const row = document.createElement("div");
        row.className = "day-row";
        row.innerHTML = `
            <div class="day-row__label">${day}</div>
            <label><input type="checkbox" data-day-enabled="${day}" ${item.enabled ? "checked" : ""} /> Enabled</label>
            <input type="time" data-day-start="${day}" value="${escapeHtml(item.start || "09:00")}" />
            <input type="time" data-day-end="${day}" value="${escapeHtml(item.end || "17:00")}" />
        `;
        els.teacherDaysGrid.appendChild(row);
    });
}

function syncTeacherFormFields() {
    syncTeacherTimezoneUi();
    if (els.teacherSlotMinutes) els.teacherSlotMinutes.value = String(state.bookingSettings.slotMinutes || 50);
    if (els.teacherBreakMinutes) els.teacherBreakMinutes.value = String(state.bookingSettings.breakMinutes || 10);
    if (els.teacherWhatsapp) els.teacherWhatsapp.value = state.contactSettings.whatsapp || "";
    if (els.teacherContactEmail) els.teacherContactEmail.value = state.contactSettings.email || "";
    if (els.teacherClassroomMeetingUrl) els.teacherClassroomMeetingUrl.value = state.contactSettings.classroomMeetingUrl || "";
    if (els.teacherRevenueTotalInput) els.teacherRevenueTotalInput.value = Number(state.teacherRevenueTotal || 0).toFixed(2);
    const offers = state.bookingSettings.courseOffers || {};
    if (els.courseAccessPrice) els.courseAccessPrice.value = String(offers.courseAccessPrice ?? 15);
    if (els.courseAccessUnits) els.courseAccessUnits.value = String(offers.courseAccessUnits ?? 15);
    if (els.freeTrialLessons) els.freeTrialLessons.value = String(offers.freeTrialLessons ?? 1);
    if (els.paypalPaymentLink) els.paypalPaymentLink.value = String(offers.paypalPaymentLink ?? "");
    if (els.paypalReminder) {
        els.paypalReminder.value = offers.paypalReminder ||
            "Just a quick reminder: when you choose to pay through PayPal, please choose Goods and Services. Choosing another option may affect my PayPal account.";
    }
    renderTeacherDays();
    renderExceptions();
    renderTeacherPackagesUi();

    const lastSync = state.bookingSettings?.lastGoogleSync;
    if (lastSync && els.googleSyncIndicator && els.googleSyncTime) {
        try {
            const date = new Date(lastSync);
            const formatted = date.toLocaleString([], {
                dateStyle: "medium",
                timeStyle: "short",
                timeZone: state.bookingSettings.timezone || getTeacherTimezone()
            });
            els.googleSyncTime.textContent = formatted;
            els.googleSyncIndicator.style.display = "inline-flex";
        } catch (e) {
            console.error("Error formatting google last sync time:", e);
            els.googleSyncIndicator.style.display = "none";
        }
    } else if (els.googleSyncIndicator) {
        els.googleSyncIndicator.style.display = "none";
    }
}

function getExceptionEndMs(item, timezone) {
    const [year, month, day] = String(item?.date || "").split("-").map(Number);
    const [endHour, endMinute] = String(item?.end || "").split(":").map(Number);
    if (![year, month, day, endHour, endMinute].every(Number.isFinite)) return NaN;

    const [startHour, startMinute] = String(item?.start || "").split(":").map(Number);
    const crossesMidnight = [startHour, startMinute].every(Number.isFinite)
        && endHour * 60 + endMinute <= startHour * 60 + startMinute;
    const endDate = crossesMidnight ? addDaysToDateKey(item.date, 1) : item.date;
    const [endYear, endMonth, endDay] = endDate.split("-").map(Number);
    return zonedDateTimeToUtcMs(timezone, endYear, endMonth, endDay, endHour, endMinute);
}

function renderExceptions() {
    if (!els.exceptionList) return;
    const now = Date.now();
    const timezone = getTeacherTimezone();
    const exceptions = (Array.isArray(state.bookingSettings.exceptions)
        ? state.bookingSettings.exceptions
        : [])
        .map((item, originalIndex) => ({ item, originalIndex }))
        .filter(({ item }) => {
            if (!item?.date || !item?.end) return true;
            const endMs = getExceptionEndMs(item, timezone);
            return !Number.isFinite(endMs) || endMs > now;
        });
    exceptions.sort((a, b) => `${a.item.date} ${a.item.start}`.localeCompare(`${b.item.date} ${b.item.start}`));

    if (!exceptions.length) {
        els.exceptionList.innerHTML = `<div class="empty-state">No busy blocks yet.</div>`;
        return;
    }

    els.exceptionList.innerHTML = exceptions.map(({ item, originalIndex }) => `
        <div class="exception-item">
            <div><strong>${escapeHtml(item.date || "")}</strong> ${escapeHtml(item.start || "")} - ${escapeHtml(item.end || "")}</div>
            <div class="small-note">${escapeHtml(item.note || "Busy")}</div>
            <div class="action-row">
                <button type="button" class="btn btn--ghost btn--small" data-remove-exception="${originalIndex}">Remove</button>
            </div>
        </div>
    `).join("");

    els.exceptionList.querySelectorAll("[data-remove-exception]").forEach((button) => {
        button.addEventListener("click", async () => {
            await withButtonLoading(button, "Removing...", async () => {
                const index = Number(button.getAttribute("data-remove-exception"));
                if (!Number.isInteger(index)) return;
                state.bookingSettings.exceptions.splice(index, 1);
                await saveTeacherSettings();
                renderExceptions();
                await renderBookingCalendar();
            });
        });
    });
}

function removeExpiredExceptions() {
    const exceptions = Array.isArray(state.bookingSettings.exceptions)
        ? state.bookingSettings.exceptions
        : [];
    const now = Date.now();
    const timezone = getTeacherTimezone();
    const active = exceptions.filter((item) => {
        if (!item?.date || !item?.end) return true;
        const endMs = getExceptionEndMs(item, timezone);
        return !Number.isFinite(endMs) || endMs > now;
    });
    const removedCount = exceptions.length - active.length;
    if (removedCount) state.bookingSettings.exceptions = active;
    return removedCount;
}

async function removeImportedCalendarExceptions() {
    const exceptions = Array.isArray(state.bookingSettings.exceptions) ? state.bookingSettings.exceptions : [];
    const manualOnly = exceptions.filter((item) => {
        const source = String(item?.source || "").toLowerCase();
        return source !== "googlecalendar" && !String(item?.sourceEventId || "").trim();
    });
    if (manualOnly.length === exceptions.length) return 0;
    state.bookingSettings.exceptions = manualOnly;
    await saveTeacherSettings();
    renderExceptions();
    return exceptions.length - manualOnly.length;
}

async function saveBookingSettingsPublicMirror() {
    const publicCourseOffers = {
        ...(state.bookingSettings.courseOffers || {}),
        packages: Array.isArray(state.bookingSettings.courseOffers?.packages)
            ? state.bookingSettings.courseOffers.packages.map((pkg, index) => ({
                id: String(pkg.id || `pkg-${index + 1}`),
                lessons: Math.max(1, Number.parseInt(pkg.lessons || "1", 10) || 1),
                price: Math.max(0.01, Number.parseFloat(pkg.price || "10") || 10),
                badge: String(pkg.badge || "").slice(0, 60),
                popular: pkg.popular === true,
            }))
            : [],
    };
    await window.db.collection("bookingSettings").doc("primary").set({
        timezone: state.bookingSettings.timezone,
        slotMinutes: state.bookingSettings.slotMinutes,
        breakMinutes: state.bookingSettings.breakMinutes,
        totalSlotMinutes: state.bookingSettings.totalSlotMinutes,
        days: state.bookingSettings.days,
        exceptions: state.bookingSettings.exceptions,
        courseOffers: publicCourseOffers,
        updatedAt: Date.now(),
    }, { merge: true });
}

async function saveContactPublicMirror() {
    await window.db.collection("bookingSettings").doc("primary").set({
        whatsapp: state.contactSettings.whatsapp || "",
        contactEmail: state.contactSettings.email || "",
        classroomMeetingUrl: state.contactSettings.classroomMeetingUrl || "",
        updatedAt: Date.now(),
    }, { merge: true });
}

async function saveTeacherSettings() {
    state.bookingSettings = ensureBookingSettingsShape(state.bookingSettings);
    window.bookingSettings = state.bookingSettings;
    await saveBookingSettingsToCloud(window.db, state.bookingSettings);
    await saveBookingSettingsPublicMirror();
}

async function saveCourseOffers() {
    const rawPayPalLink = (els.paypalPaymentLink?.value || "").trim();
    const paypalPaymentLink = normalizePayPalLink(rawPayPalLink);
    if (rawPayPalLink && !paypalPaymentLink) {
        throw new Error("Use a secure https://paypal.com or https://paypal.me payment link.");
    }
    state.bookingSettings.courseOffers = {
        ...state.bookingSettings.courseOffers,
        courseAccessPrice: toMoneyValue(els.courseAccessPrice?.value),
        courseAccessUnits: Math.max(1, Number.parseInt(els.courseAccessUnits?.value || "15", 10) || 15),
        freeTrialLessons: Math.max(0, Number.parseInt(els.freeTrialLessons?.value || "1", 10) || 0),
        paypalPaymentLink: paypalPaymentLink.slice(0, 500),
        paypalReminder: (els.paypalReminder?.value || "").trim().slice(0, 500),
        updatedAt: Date.now(),
    };
    await saveTeacherSettings();
    updateStudentOfferUi();
    setStatus(els.courseOffersMsg, "Course offers saved.", "success");
}

function renderTeacherPackagesUi() {
    if (!els.teacherPackagesContainer) return;
    const offers = state.bookingSettings.courseOffers || {};
    const pkgs = offers.packages || [];
    els.teacherPackagesContainer.innerHTML = "";

    if (pkgs.length === 0) {
        els.teacherPackagesContainer.innerHTML = `<div class="small-note" style="text-align: center; padding: 10px; color: var(--muted);">No packages defined. Click 'Add New Package' to get started.</div>`;
        return;
    }

    pkgs.forEach((p, idx) => {
        const row = document.createElement("div");
        row.className = "package-row";
        row.dataset.id = p.id || `pkg-${idx}-${Date.now()}`;
        row.style.cssText = "display: flex; gap: 10px; align-items: center; background: var(--bg-soft); padding: 8px 12px; border: 1px solid var(--line); border-radius: var(--radius-md); margin-bottom: 8px; flex-wrap: wrap;";
        row.innerHTML = `
            <div style="flex: 2; min-width: 140px;">
                <span style="font-size: 0.75rem; color: var(--muted); display: block; margin-bottom: 2px;">Badge / Discount Label</span>
                <input type="text" class="package-badge-input" value="${escapeHtml(p.badge || "")}" placeholder="e.g. Save 7%" style="width: 100%; padding: 4px 8px; font-size: 0.85rem;" />
            </div>
            <div style="flex: 1; min-width: 70px;">
                <span style="font-size: 0.75rem; color: var(--muted); display: block; margin-bottom: 2px;">Lessons</span>
                <input type="number" class="package-lessons-input" value="${p.lessons || 1}" min="1" step="1" required style="width: 100%; padding: 4px 8px; font-size: 0.85rem;" />
            </div>
            <div style="flex: 1; min-width: 80px;">
                <span style="font-size: 0.75rem; color: var(--muted); display: block; margin-bottom: 2px;">Price (USD)</span>
                <input type="number" class="package-price-input" value="${p.price || 15}" min="0.01" step="0.01" required style="width: 100%; padding: 4px 8px; font-size: 0.85rem;" />
            </div>
            <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; width: 50px; min-width: 50px;">
                <span style="font-size: 0.75rem; color: var(--muted); display: block; margin-bottom: 2px; text-align: center;">Popular</span>
                <input type="radio" name="popular_package" class="package-popular-input" ${p.popular ? "checked" : ""} style="cursor: pointer; transform: scale(1.1);" />
            </div>
            <div style="margin-top: 15px;">
                <button type="button" class="btn btn--danger package-delete-btn" style="padding: 4px 8px; font-size: 0.8rem; background: #ef4444; color: #fff; border: none; border-radius: 4px; cursor: pointer;">Delete</button>
            </div>
        `;

        row.querySelector(".package-delete-btn")?.addEventListener("click", () => {
            row.remove();
        });

        els.teacherPackagesContainer.appendChild(row);
    });
}

function gatherPackagesFromUi() {
    if (!els.teacherPackagesContainer) return [];
    const rows = els.teacherPackagesContainer.querySelectorAll(".package-row");
    const pkgs = [];
    rows.forEach(row => {
        const id = row.dataset.id;
        const badgeInput = row.querySelector(".package-badge-input");
        const lessonsInput = row.querySelector(".package-lessons-input");
        const priceInput = row.querySelector(".package-price-input");
        const popularInput = row.querySelector(".package-popular-input");

        const badge = (badgeInput?.value || "").trim();
        const lessons = Math.max(1, Number.parseInt(lessonsInput?.value || "1", 10) || 1);
        const price = Number.parseFloat(priceInput?.value || "0");
        if (!(price > 0)) return;
        const popular = popularInput ? popularInput.checked : false;

        pkgs.push({ id, badge, lessons, price, popular });
    });
    return pkgs;
}

async function saveTeacherPackages() {
    const gatheredPackages = gatherPackagesFromUi();
    const pkgs = gatheredPackages;
    if (pkgs.length > 0) {
        const popularCount = pkgs.filter(p => p.popular).length;
        if (popularCount === 0) {
            pkgs[0].popular = true;
        } else if (popularCount > 1) {
            let found = false;
            pkgs.forEach(p => {
                if (p.popular) {
                    if (!found) found = true;
                    else p.popular = false;
                }
            });
        }
    }
    state.bookingSettings.courseOffers.packages = pkgs;
    await saveTeacherSettings();
    await loadPublicSettings({ force: true });
    updateStudentOfferUi();
    renderTeacherPackagesUi();
}

async function saveTeacherContactSettings() {
    await saveContactSettingsToCloud(window.db, window.firebase, state.contactSettings);
    await saveContactPublicMirror();
}

let publicBookingPrivacyMigrationDone = false;

async function refreshTeacherDashboard() {
    if (!state.teacherUser || state.teacherRole !== "teacher") return;
    const teacherSnap = await window.db.collection("teachers").doc(state.teacherUser.uid).get();
    const teacherData = teacherSnap.exists ? (teacherSnap.data() || {}) : {};
    state.teacherCalendarStatistics = teacherData.calendarStatistics || state.teacherCalendarStatistics || {};
    state.teacherRevenueTotal = Number.isFinite(Number(teacherData.revenueTotal))
        ? Number(teacherData.revenueTotal)
        : 0;
    state.bookingSettings = ensureBookingSettingsShape({
        ...getDefaultBookingSettings(""),
        ...(teacherData.bookingSettings || {}),
    });
    state.contactSettings = {
        ...createInitialContactSettings(),
        ...(teacherData.contactSettings || {}),
    };
    window.bookingSettings = state.bookingSettings;
    const autoTimezoneChanged = await syncAutoTeacherTimezoneIfNeeded({ persist: false });
    const removedExpired = removeExpiredExceptions();
    if (autoTimezoneChanged || removedExpired > 0) {
        await saveTeacherSettings();
    }
    await refreshRuntimeBusyBlocks({ force: autoTimezoneChanged });
    syncTeacherFormFields();
    await refreshTeacherBookings({ reconcile: false });
    renderTeacherWeekCalendar();
    const secondaryLoads = [
        state.activeTeacherTab === "tab-students" ? refreshTeacherStudents() : Promise.resolve(),
        refreshGoogleCalendarStatus(),
        renderBookingCalendar(),
        reconcileStudentBalances().then(async (result) => {
            if (result?.chargedCount) {
                await Promise.all([refreshTeacherStudents(), refreshTeacherBookings({ reconcile: false })]);
            }
            return result;
        }),
    ];
    Promise.allSettled(secondaryLoads).then((results) => {
        results.filter((result) => result.status === "rejected").forEach((result) => {
            console.warn("A secondary teacher dashboard task failed.", result.reason);
        });
    });
    updateTeacherOverviewStats();
}

function switchTeacherTab(tabId) {
    if (!tabId) return;
    const teacherDash = document.getElementById("teacherDashboard");
    if (!teacherDash) return;

    const tabBtns = teacherDash.querySelectorAll(".teacher-nav-tabs .teacher-tab-btn");
    const tabPanels = teacherDash.querySelectorAll(".teacher-tab-content");

    tabBtns.forEach((btn) => {
        const isActive = btn.dataset.teacherTab === tabId;
        btn.classList.toggle("is-active", isActive);
        btn.setAttribute("aria-selected", isActive ? "true" : "false");
    });

    tabPanels.forEach((panel) => {
        const isActive = panel.id === tabId;
        panel.classList.toggle("is-active", isActive);
        if (isActive) {
            panel.removeAttribute("hidden");
        } else {
            panel.setAttribute("hidden", "hidden");
        }
    });

    state.activeTeacherTab = tabId;
    if (tabId === "tab-schedule") {
        refreshTeacherCalendarData({ force: true }).catch((error) => console.warn("Could not refresh teacher schedule.", error));
    }
    if (tabId === "tab-students" && Date.now() - state.teacherStudentsLastRefreshAt >= 30000) {
        refreshTeacherStudents().catch((error) => console.warn("Could not refresh students.", error));
    }
    if (tabId === "tab-analytics") {
        openTeacherAnalyticsTab().catch((error) => console.warn("Could not load analytics tab.", error));
    }
    if (tabId === "tab-reviews" && !state.teacherLessonFeedbackLoaded) {
        ensureAllReviewsLoaded().catch((error) => console.warn("Could not load all reviews.", error));
        refreshTeacherLessonFeedback().catch((error) => {
            console.warn("Could not load lesson feedback.", error);
        });
    }
}


function renderTeacherUpcomingLessonBanner(...args) { return teacherCalendarMod?.renderTeacherUpcomingLessonBanner(...args); }

function updateTeacherOverviewStats() {
    const teacherNameEl = document.getElementById("dashTeacherName");
    const activeStudentsEl = document.getElementById("dashActiveStudentsVal");
    const upcomingBookingsEl = document.getElementById("dashUpcomingBookingsVal");
    const hoursTaughtEl = document.getElementById("dashHoursTaughtVal");
    const ratingEl = document.getElementById("dashRatingVal");

    if (teacherNameEl) {
        teacherNameEl.textContent = state.profileSettings?.teacherName || state.teacherUser?.displayName || "Jaffer";
    }

    const bookingsList = state.bookingCache instanceof Map
        ? Array.from(state.bookingCache.values())
        : (Array.isArray(state.bookingCache) ? state.bookingCache : []);

    const now = Date.now();
    const manualStudentCount = state.profileSettings?.studentsCountManual === true
        ? String(state.profileSettings?.studentsCount || "").trim()
        : "";
    const displayedStudentCount = manualStudentCount || getActiveStudentCount().toLocaleString();

    // Active students combines current accounts with unique taught students
    // retained by the existing Preply/platform synchronization history.
    if (activeStudentsEl) {
        activeStudentsEl.textContent = displayedStudentCount;
    }

    // 2. Calculate Upcoming Bookings
    if (upcomingBookingsEl) {
        const upcomingCount = bookingsList.filter((b) => {
            const status = String(b.status || "confirmed").toLowerCase();
            return status !== "canceled" && status !== "completed" && !isLessonHistorical(b, now);
        }).length;
        upcomingBookingsEl.textContent = upcomingCount;
    }

    if (hoursTaughtEl) {
        const baseStr = state.profileSettings?.hoursTaught || "1,200+";
        const parsedBase = parseInt(String(baseStr).replace(/[^0-9]/g, ""), 10);
        const totalLessons = Number.isFinite(parsedBase) ? parsedBase : 1200;
        hoursTaughtEl.textContent = `${totalLessons.toLocaleString()}+`;
    }

    // 4. Calculate Average Rating
    if (ratingEl) {
        if (Array.isArray(state.reviews) && state.reviews.length > 0) {
            const sum = state.reviews.reduce((acc, r) => acc + (Number(r.rating) || 5), 0);
            const avg = (sum / state.reviews.length).toFixed(1);
            ratingEl.textContent = avg;
        } else {
            ratingEl.textContent = "5.0";
        }
    }

    // 5. Show cumulative payments received, independent from remaining lesson credit.
    const dashTotalBalanceEl = document.getElementById("dashTotalStudentBalanceVal");
    const headTotalBalanceEl = document.getElementById("teacherTotalStudentBalanceHead");
    const headTotalStudentsEl = document.getElementById("teacherTotalStudentsCount");

    const studentList = Array.isArray(state.studentsCache) && state.studentsCache.length > 0
        ? state.studentsCache
        : Array.from(state.studentCache.values());

    const formattedTotalBalance = formatMoney(Number(state.teacherRevenueTotal ?? 0));

    if (dashTotalBalanceEl) {
        dashTotalBalanceEl.textContent = formattedTotalBalance;
    }
    if (headTotalBalanceEl) {
        headTotalBalanceEl.textContent = formattedTotalBalance;
    }
    if (headTotalStudentsEl) {
        headTotalStudentsEl.textContent = manualStudentCount || String(studentList.length || 0);
    }

    renderTeacherUpcomingLessonBanner();
    updateSystemSyncStatusIndicator();
}

function parseProfileCounter(value, fallback = 0) {
    const parsed = Number.parseInt(String(value || "").replace(/[^\d]/g, ""), 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function getActiveStudentCount(students = state.studentsCache, statistics = state.teacherCalendarStatistics) {
    const registered = Array.isArray(students) ? students : [];
    const registeredAliases = new Set();
    registered.forEach((student) => [student.id, student.uid, student.email, student.name].forEach((value) => {
        const key = String(value || "").trim().toLowerCase();
        if (key) registeredAliases.add(key);
    }));
    const taught = new Set([
        ...(Array.isArray(statistics?.knownStudentKeys) ? statistics.knownStudentKeys : []),
        ...(Array.isArray(statistics?.knownPlatformStudentKeys) ? statistics.knownPlatformStudentKeys : []),
    ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean));
    let externalTaught = 0;
    taught.forEach((key) => { if (!registeredAliases.has(key)) externalTaught += 1; });
    return registered.length + externalTaught;
}

async function syncPublicStudentCounts(students = state.studentsCache) {
    const registeredCount = Array.isArray(students) ? students.length : 0;
    const activeCount = getActiveStudentCount(students);
    const currentRegistered = parseProfileCounter(state.profileSettings?.registeredStudentsCount, -1);
    const currentActive = parseProfileCounter(state.profileSettings?.activeStudentsCount ?? state.profileSettings?.studentsCount, -1);
    if (currentRegistered === registeredCount && currentActive === activeCount) return false;
    const profilePatch = { registeredStudentsCount: String(registeredCount), activeStudentsCount: String(activeCount) };
    if (state.profileSettings?.studentsCountManual !== true) profilePatch.studentsCount = String(activeCount);
    state.profileSettings = { ...state.profileSettings, ...profilePatch };
    await window.db.collection("teacherProfile").doc("primary").set({
        ...profilePatch, studentCountsUpdatedAt: Date.now(),
    }, { merge: true });
    saveLocalProfileSettings("teacher_profile_v1", state.profileSettings);
    renderProfileUi();
    return true;
}

function renderPreplyStatisticsSummary(statistics = {}) {
    if (!els.preplyStatsSummary) return;
    const initialized = statistics.initialized === true;
    els.preplyStatsSummary.hidden = false;
    els.preplyStatsSummary.innerHTML = initialized
        ? `
            <strong>Preply automatic statistics active</strong>
            <span>${Number(statistics.processedEventIds?.length || 0)} completed calendar lessons tracked</span>
            <span>${Number(statistics.knownStudentKeys?.length || 0)} unique calendar students recognized</span>
            <span>${Number(statistics.processedPlatformBookingIds?.length || 0)} completed platform lessons tracked</span>
            <span>${Number(statistics.knownPlatformStudentKeys?.length || 0)} unique platform students recognized</span>
            <small>Last sync: ${statistics.lastSyncedAt ? escapeHtml(new Date(statistics.lastSyncedAt).toLocaleString()) : "Not synced yet"}</small>
        `
        : `
            <strong>Preply statistics are not initialized</strong>
            <span>The first sync records existing events as the baseline without increasing your public totals.</span>
        `;
}

async function syncPreplyStatistics(...args) { return teacherCalendarMod?.syncPreplyStatistics(...args); }

async function syncPlatformStatistics(...args) { return teacherCalendarMod?.syncPlatformStatistics(...args); }

function stopPreplyStatisticsAutoSync() {
    if (!state.preplyStatisticsSyncTimer) return;
    window.clearInterval(state.preplyStatisticsSyncTimer);
    state.preplyStatisticsSyncTimer = null;
}

function startPreplyStatisticsAutoSync() {
    stopPreplyStatisticsAutoSync();
    if (!state.teacherUser || state.teacherRole !== "teacher") return;
    state.preplyStatisticsSyncTimer = window.setInterval(() => {
        if (document.hidden || !state.teacherUser || state.teacherRole !== "teacher") return;
        syncPreplyStatistics()
            .then(() => syncPlatformStatistics())
            .catch((error) => {
            console.warn("Automatic completed-lesson statistics sync failed.", error);
        });
    }, 24 * 60 * 60 * 1000);
}

function updateSystemSyncStatusIndicator(...args) { return teacherCalendarMod?.updateSystemSyncStatusIndicator(...args); }

if (typeof window !== "undefined") {
    window.addEventListener("online", updateSystemSyncStatusIndicator);
    window.addEventListener("offline", updateSystemSyncStatusIndicator);

    document.addEventListener("DOMContentLoaded", () => {
        document.getElementById("teacherSystemStatusBadge")?.addEventListener("click", async () => {
            const textEl = document.getElementById("teacherStatusText");
            const dotEl = document.getElementById("teacherStatusDot");
            if (textEl && dotEl) {
                textEl.textContent = "🔄 Checking Connection & Sync...";
                dotEl.style.background = "#3b82f6";
            }
            try {
                await refreshRuntimeBusyBlocks({ force: true });
            } catch (err) {
                console.error("Manual sync check failed:", err);
            }
            updateSystemSyncStatusIndicator();
        });
    });
}

async function refreshTeacherBookings({ reconcile = false, bookingSnapshot = null } = {}) {
    state.bookingCache = await renderTeacherBookings({
        db: window.db,
        teacherBookingList: els.teacherBookingList,
        bookingCache: state.bookingCache,
        escapeHtml,
        formatSlotTime,
        bookingSnapshot,
    });
    renderTeacherWeekCalendar();
    updateTeacherOverviewStats();
    if (reconcile) {
        reconcileStudentBalances().then(async (balanceResult) => {
            if (balanceResult.chargedCount && els.teacherStudentsMsg) {
                setStatus(els.teacherStudentsMsg, `Deducted ${balanceResult.chargedCount} due lesson charge${balanceResult.chargedCount === 1 ? "" : "s"}.`, "success");
                await refreshTeacherStudents();
            } else if (balanceResult.missingPriceCount && els.teacherStudentsMsg) {
                setStatus(els.teacherStudentsMsg, "Some due lessons were not deducted because lesson price is not set.", "error");
            }
        }).catch((error) => console.warn("Background lesson consumption check failed.", error));
    }
}

function renderTeacherWeekCalendar(...args) { return teacherCalendarMod?.renderTeacherWeekCalendar(...args); }

function clearTeacherCalendarDropPreview() {
    document.querySelectorAll(".teacher-calendar-day-column.is-drop-target").forEach((column) => {
        column.classList.remove("is-drop-target");
    });
    document.querySelectorAll(".teacher-calendar-drop-preview").forEach((preview) => preview.remove());
}

function getTeacherCalendarDropDetails(column, clientY, booking) {
    const dateKey = column?.dataset.calendarDate || "";
    const startHour = Number(column?.dataset.calendarStartHour || 0);
    const endHour = Number(column?.dataset.calendarEndHour || 24);
    const rect = column?.getBoundingClientRect();
    if (!dateKey || !rect) return null;
    const durationMinutes = Number(
        booking?.durationMinutes
        || booking?.slotMinutes
        || state.bookingSettings?.slotMinutes
        || 50
    );
    const rawMinutes = startHour * 60 + (clientY - rect.top);
    const snappedMinutes = Math.round(rawMinutes / 30) * 30;
    const latestStart = endHour * 60 - durationMinutes;
    const localMinutes = Math.max(startHour * 60, Math.min(latestStart, snappedMinutes));
    const [year, month, day] = dateKey.split("-").map(Number);
    const timezone = state.bookingSettings?.timezone || getTeacherTimezone();
    const slot = zonedDateTimeToUtcMs(
        timezone,
        year,
        month,
        day,
        Math.floor(localMinutes / 60),
        localMinutes % 60
    );
    return {
        slot,
        top: localMinutes - startHour * 60,
        height: Math.max(28, durationMinutes),
        durationMinutes,
    };
}

function showTeacherCalendarDropPreview(column, details) {
    clearTeacherCalendarDropPreview();
    if (!column || !details) return;
    column.classList.add("is-drop-target");
    const preview = document.createElement("div");
    preview.className = "teacher-calendar-drop-preview";
    preview.style.top = `${details.top}px`;
    preview.style.height = `${details.height}px`;
    preview.textContent = new Date(details.slot).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: state.bookingSettings?.timezone || getTeacherTimezone(),
    });
    column.appendChild(preview);
}

function showTeacherCalendarSelectionPreview(column, details, label = "New lesson") {
    document.querySelectorAll(".teacher-calendar-selection-preview").forEach((preview) => preview.remove());
    if (!column || !details) return;
    const preview = document.createElement("div");
    preview.className = "teacher-calendar-selection-preview";
    preview.style.top = `${details.top}px`;
    preview.style.height = `${Math.max(28, details.height)}px`;
    preview.innerHTML = `<span>${escapeHtml(label)}</span><strong>${escapeHtml(new Date(details.slot).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: state.bookingSettings?.timezone || getTeacherTimezone(),
    }))}</strong>`;
    column.appendChild(preview);
    return preview;
}

function clearTeacherCalendarSelectionPreview() {
    document.querySelectorAll(".teacher-calendar-selection-preview").forEach((preview) => preview.remove());
}

async function commitTeacherCalendarMove(dragState, newSlot) {
    if (!dragState?.bookingId || !dragState.booking || !newSlot) return;
    if (newSlot === Number(dragState.booking.slot || 0)) return;
    if (newSlot <= Date.now()) {
        setStatus(els.teacherBookingMsg, "Choose a future time.", "error");
        renderTeacherWeekCalendar();
        return;
    }
    try {
        setAppLoading(true, "Moving lesson...");
        const previousSlot = Number(dragState.booking.slot || 0);
        await rescheduleTeacherBooking(dragState.bookingId, dragState.booking, newSlot);
        await refreshRuntimeBusyBlocks({ force: true });
        await refreshTeacherBookings();
        await renderBookingCalendar();
        setStatus(els.teacherBookingMsg, "Lesson moved. The student schedule and Google Calendar are updated.", "success");
        offerTeacherCalendarUndo(dragState.bookingId, previousSlot);
    } catch (error) {
        renderTeacherWeekCalendar();
        setStatus(els.teacherBookingMsg, error.message || "Could not move the lesson.", "error");
    } finally {
        state.teacherCalendarDrag = {
            ...dragState,
            endedAt: Date.now(),
        };
        setAppLoading(false);
    }
}

function startBalanceReconcileAutoRefresh() {
    if (state.balanceReconcileTimer) return;
    state.balanceReconcileTimer = window.setInterval(() => {
        if (!state.teacherUser || state.teacherRole !== "teacher") return;
        if (document.hidden) return;
        if (state.balanceReconcileInFlight) return;
        state.balanceReconcileInFlight = reconcileStudentBalances()
            .then(async (result) => {
                if (result?.chargedCount) {
                    setStatus(els.teacherStudentsMsg, `Deducted ${result.chargedCount} due lesson charge${result.chargedCount === 1 ? "" : "s"}.`, "success");
                    await refreshTeacherStudents();
                    await refreshTeacherBookings({ reconcile: false });
                }
            })
            .catch(console.error)
            .finally(() => { state.balanceReconcileInFlight = null; });
    }, 2 * 60 * 60 * 1000);
}

function stopBalanceReconcileAutoRefresh() {
    if (!state.balanceReconcileTimer) return;
    window.clearInterval(state.balanceReconcileTimer);
    state.balanceReconcileTimer = null;
}

function updateAvatarPreview(url) {
    const container = document.getElementById("avatarPreviewContainer");
    const img = document.getElementById("avatarPreviewImg");
    if (!container || !img) return;
    const cleanUrl = (url || "").trim();
    if (cleanUrl && (cleanUrl.startsWith("http") || cleanUrl.startsWith("data:image"))) {
        img.src = cleanUrl;
        container.style.display = "flex";
    } else {
        container.style.display = "none";
        img.removeAttribute("src");
    }
}

function getClassroomMeetingUrl(booking) {
    const bookingUrl = normalizeMeetingUrl(booking?.meetingUrl);
    if (bookingUrl) return bookingUrl;
    const configuredUrl = normalizeMeetingUrl(state.contactSettings?.classroomMeetingUrl);
    if (configuredUrl) return configuredUrl;
    return "";
}

function renderProfileUi() {
    const p = state.profileSettings || createInitialProfileSettings();
    if (els.preplyTeacherName) els.preplyTeacherName.textContent = p.name || "Jaffer";
    if (els.preplyArabicName) els.preplyArabicName.textContent = "";
    if (els.preplyTeacherHeadline) els.preplyTeacherHeadline.textContent = p.headline || "";
    if (els.preplyHoursBadge) els.preplyHoursBadge.textContent = p.hoursTaught || "1,200+";
    if (els.preplyStudentsBadge) {
        els.preplyStudentsBadge.textContent = p.studentsCountManual === true
            ? (p.studentsCount || "0")
            : (p.activeStudentsCount ?? p.studentsCount ?? "0");
    }
    if (els.preplyQuoteArabic) els.preplyQuoteArabic.textContent = p.quoteArabic ? `"${p.quoteArabic.replace(/^["'«»]|["'«»]$/g, '')}"` : "";
    if (els.preplyBioText) {
        els.preplyBioText.innerHTML = escapeHtml(p.bioText || "").replace(/\n/g, "<br>");

        // Reset collapsible state to collapsed by default
        els.preplyBioText.style.maxHeight = "180px";
        if (els.preplyBioToggleText) els.preplyBioToggleText.textContent = "Read more";
        if (els.preplyBioToggleChevron) els.preplyBioToggleChevron.style.transform = "rotate(0deg)";
        if (els.bioFadeOverlay) {
            els.bioFadeOverlay.style.opacity = "1";
            els.bioFadeOverlay.style.display = "block";
        }

        // Measure after a small delay to let browser calculate rendering sizes
        setTimeout(() => {
            const isCollapsible = els.preplyBioText.scrollHeight > 185;
            if (els.preplyBioToggleBtn) {
                els.preplyBioToggleBtn.style.display = isCollapsible ? "inline-flex" : "none";
            }
            if (els.bioFadeOverlay) {
                els.bioFadeOverlay.style.display = isCollapsible ? "block" : "none";
            }
        }, 50);
    }
    if (els.preplyRateDisplay) {
        const configuredRateText = String(p.rateText || "").trim();
        els.preplyRateDisplay.textContent = configuredRateText
            ? (/^regular rate\s*:/i.test(configuredRateText) ? configuredRateText : `Regular rate: ${configuredRateText}`)
            : "Rate set by teacher";
    }

    if (els.preplyAvatarContainer) {
        const avatarStr = (p.avatarUrl || "").trim();
        if (avatarStr && (avatarStr.startsWith("http") || avatarStr.startsWith("data:image"))) {
            els.preplyAvatarContainer.innerHTML = `
                <img src="${escapeHtml(avatarStr)}" alt="Teacher Avatar" decoding="async" fetchpriority="high" class="teacher-avatar-img" style="object-fit:cover; width:100%; height:100%; border-radius:50%;" />
                <span class="online-status-badge" title="Online & Available"></span>
            `;
        }
    }
    updateAvatarPreview(p.avatarUrl);

    if (els.preplyVideoContainer && p.videoUrl && p.videoUrl.trim()) {
        const videoHtml = buildProfileVideoHtml(p.videoUrl);
        if (videoHtml) {
            els.preplyVideoContainer.innerHTML = videoHtml;
        } else {
            els.preplyVideoContainer.innerHTML = `
                <div class="video-preview-overlay">
                    <div class="video-preview-text">
                        <strong>Video link not supported</strong>
                        <p>Use a YouTube, Vimeo, or direct MP4/WebM video link.</p>
                    </div>
                </div>
            `;
        }
    }

    if (els.teacherProfileNameInput) els.teacherProfileNameInput.value = p.name || "";
    if (els.teacherProfileRateInput) els.teacherProfileRateInput.value = p.rateText || "";
    if (els.teacherProfileHeadlineInput) els.teacherProfileHeadlineInput.value = p.headline || "";
    if (els.teacherProfileAvatarUrlInput) els.teacherProfileAvatarUrlInput.value = p.avatarUrl || "";
    if (els.teacherProfileVideoUrlInput) els.teacherProfileVideoUrlInput.value = p.videoUrl || "";
    if (els.teacherProfileHoursInput) els.teacherProfileHoursInput.value = p.hoursTaught || "";
    const isManualStudents = p.studentsCountManual === true;
    if (els.teacherProfileStudentsAutoToggle) {
        els.teacherProfileStudentsAutoToggle.checked = !isManualStudents;
    }
    if (els.teacherProfileStudentsInput) {
        const autoCount = p.activeStudentsCount ?? (Array.isArray(state.studentsCache) && state.studentsCache.length ? String(getActiveStudentCount()) : (p.studentsCount || ""));
        els.teacherProfileStudentsInput.value = isManualStudents ? (p.studentsCount || "") : String(autoCount);
        els.teacherProfileStudentsInput.disabled = !isManualStudents;
    }
    if (els.teacherProfileQuoteInput) els.teacherProfileQuoteInput.value = p.quoteArabic || "";
    if (els.teacherProfileBioInput) els.teacherProfileBioInput.value = p.bioText || "";
    updateStudentOfferUi();
}

async function ensureAllReviewsLoaded() {
    if (state.reviewsLoadedAll || !window.db) return state.reviews;
    if (state.reviewsLoadInFlight) return state.reviewsLoadInFlight;
    state.reviewsLoadInFlight = loadCloudReviews(window.db, state.reviews, { limit: 100 })
        .then((reviews) => {
            if (Array.isArray(reviews) && reviews.length) {
                state.reviews = reviews
                    .filter((review) => !["rev-preply-1", "rev-preply-2", "rev-preply-3"].includes(review.id))
                    .sort((a, b) => getReviewTimestamp(b) - getReviewTimestamp(a));
                saveLocalReviews("teacher_reviews_v1", state.reviews);
            }
            state.reviewsLoadedAll = true;
            state.reviewsMayHaveMore = false;
            renderReviewsUi();
            return state.reviews;
        })
        .finally(() => { state.reviewsLoadInFlight = null; });
    return state.reviewsLoadInFlight;
}

async function syncPublicReviewSummary(reviews = state.reviews) {
    const list = Array.isArray(reviews) ? reviews : [];
    const count = list.length;
    const average = count
        ? Math.round((list.reduce((sum, review) => sum + Number(review.rating || 5), 0) / count) * 100) / 100
        : 0;
    const oldCount = Number(state.profileSettings?.reviewsTotalCount || 0);
    const oldAverage = Number(state.profileSettings?.reviewsAverageRating || 0);
    state.profileSettings = { ...state.profileSettings, reviewsTotalCount: count, reviewsAverageRating: average };
    if (oldCount === count && oldAverage === average) return false;
    await window.db.collection("teacherProfile").doc("primary").set({
        reviewsTotalCount: count,
        reviewsAverageRating: average,
        reviewsSummaryUpdatedAt: Date.now(),
    }, { merge: true });
    saveLocalProfileSettings("teacher_profile_v1", state.profileSettings);
    return true;
}

function renderReviewsUi() {
    const list = state.reviews || [];
    const loadedCount = list.length;
    const storedTotal = Math.max(0, Number(state.profileSettings?.reviewsTotalCount || 0));
    const count = state.reviewsLoadedAll ? loadedCount : Math.max(loadedCount, storedTotal);
    let totalStars = 0;
    list.forEach(r => { totalStars += Number(r.rating || 5); });
    const storedAverage = Number(state.profileSettings?.reviewsAverageRating || 0);
    const avgScore = !state.reviewsLoadedAll && storedAverage > 0
        ? storedAverage.toFixed(1)
        : loadedCount > 0 ? (totalStars / loadedCount).toFixed(1) : "5.0";

    const hidePublic = !!state.profileSettings?.hideReviewsPublic;
    if (els.studentReviewsSection) {
        els.studentReviewsSection.hidden = hidePublic;
    }
    if (els.togglePublicReviewsBtn) {
        els.togglePublicReviewsBtn.textContent = hidePublic ? "Show Reviews" : "Hide Reviews";
        els.togglePublicReviewsBtn.className = hidePublic ? "btn btn--primary" : "btn btn--outline";
    }

    if (els.preplyReviewCountBadge) els.preplyReviewCountBadge.textContent = String(count);
    if (els.preplyReviewCountHeader) els.preplyReviewCountHeader.textContent = String(count);
    if (els.preplyAverageRatingLabel) els.preplyAverageRatingLabel.textContent = avgScore;
    if (els.preplyAverageScoreText) els.preplyAverageScoreText.textContent = avgScore;
    if (els.teacherReviewsCountLabel) els.teacherReviewsCountLabel.textContent = String(count);

    if (els.preplyReviewsSort) {
        els.preplyReviewsSort.value = state.reviewsSortMode || "newest";
    }

    if (els.preplyReviewsGrid) {
        if (!loadedCount) {
            els.preplyReviewsGrid.innerHTML = `<div class="small-note">No reviews published yet. Be the first to leave a review!</div>`;
        } else {
            const sortedList = sortReviews(list, state.reviewsSortMode);
            const visibleReviews = state.reviewsExpanded ? sortedList : sortedList.slice(0, 6);
            els.preplyReviewsGrid.innerHTML = visibleReviews
                .map((r) => buildPublicReviewCardHtml(r, "Jaffer"))
                .join("");
        }
    }

    if (els.studentReviewsToggleBtn) {
        const hasMoreReviews = count > 6 || state.reviewsMayHaveMore;
        els.studentReviewsToggleBtn.hidden = !hasMoreReviews;
        els.studentReviewsToggleBtn.textContent = state.reviewsExpanded
            ? "Show fewer reviews"
            : (state.reviewsLoadedAll ? `Show all ${count} reviews` : "Show more reviews");
        els.studentReviewsToggleBtn.setAttribute("aria-expanded", state.reviewsExpanded ? "true" : "false");
    }

    if (els.teacherReviewsAdminList) {
        if (!loadedCount) {
            els.teacherReviewsAdminList.innerHTML = `<div class="small-note">No reviews stored yet.</div>`;
        } else {
            els.teacherReviewsAdminList.innerHTML = list.map((r) => buildAdminReviewCardHtml(r)).join("");
        }
    }
}

function syncStudentReviewUi() {
    if (!els.studentReviewCard || !els.studentReviewForm || !els.studentReviewSuccessBox) return;
    const user = state.currentUser;
    const studentProfile = state.studentProfile || {};
    const hasReviewed = localStorage.getItem(`review_submitted_${user?.uid || user?.email || "guest"}`) === "true" || studentProfile.hasSubmittedReview === true;
    const reviewRequested = studentProfile.reviewRequested === true && !hasReviewed;
    const requestStamp = studentProfile.reviewRequestedAt?.toMillis?.()
        || studentProfile.reviewRequestedAt?.seconds
        || studentProfile.reviewRequestedAt
        || "active";
    const promptSessionKey = `review_prompt_later_${user?.uid || user?.email || "guest"}_${requestStamp}`;
    if (els.studentReviewPrompt) {
        els.studentReviewPrompt.hidden = !reviewRequested || sessionStorage.getItem(promptSessionKey) === "true";
        els.studentReviewPrompt.dataset.sessionKey = promptSessionKey;
    }

    const shouldShowReviewCard = reviewRequested && !hasReviewed;
    els.studentReviewCard.hidden = !shouldShowReviewCard;
    els.studentReviewCard.style.display = shouldShowReviewCard ? "" : "none";

    if (hasReviewed) {
        els.studentReviewForm.hidden = true;
        els.studentReviewSuccessBox.hidden = false;
    } else if (!reviewRequested) {
        els.studentReviewForm.hidden = true;
        els.studentReviewSuccessBox.hidden = false;
        els.studentReviewSuccessBox.innerHTML = `
            <span class="badge-dot"></span>
            <strong>Review not requested yet</strong>
            <p class="small-note">The review form appears here only when the teacher asks you for feedback.</p>
        `;
    } else {
        els.studentReviewForm.hidden = false;
        els.studentReviewSuccessBox.hidden = true;
        els.studentReviewSuccessBox.innerHTML = `
            <span class="badge-dot"></span>
            <strong>Thank you for your feedback!</strong>
            <p class="small-note">Your feedback has been published on the teacher's profile.</p>
        `;
    }
}

function closeStudentLessonsModal() {
    const modal = document.getElementById("studentLessonsModal");
    modal?.classList.remove("modal--open");
    modal?.setAttribute("aria-hidden", "true");
}

function renderStudentLessonRecords(rows, className) {
    if (!rows.length) return '<div class="small-note">No lessons in this section.</div>';
    return rows.map((booking) => {
        const slot = getBookingSlotMs(booking.slot);
        const duration = Number(booking.durationMinutes || booking.slotMinutes || state.bookingSettings?.slotMinutes || 50);
        const dateLabel = slot ? new Date(slot).toLocaleString([], { dateStyle: "medium", timeStyle: "short", timeZone: getTeacherTimezone() }) : "Date unavailable";
        const status = String(booking.status || "booked").toLowerCase();
        const detail = booking.isFreeTrial ? "Free trial" : `${duration} minutes · ${status}`;
        const deductions = (Array.isArray(booking.deductions) ? booking.deductions : []).filter((entry) => String(entry.type || "consume") === "consume");
        const ledger = booking.accounting || deductions[0] || null;
        let accounting = "Price: unavailable / legacy";
        if (ledger && Number.isFinite(Number(ledger.amount))) {
            const difference = Number(ledger.defaultPriceAtBooking || 0) - Number(ledger.amount || 0);
            const differenceLabel = difference > 0 ? ` · Discount: ${formatMoney(difference)}` : difference < 0 ? ` · Adjustment: +${formatMoney(Math.abs(difference))}` : "";
            accounting = `Booking ID: ${booking.id} · Lesson deducted: ${Number(ledger.lessonDeducted ?? 1)} · Price: ${formatMoney(ledger.amount)} ${ledger.currency || "USD"} · Pricing: ${ledger.pricingSource || "legacy"}${Number(ledger.defaultPriceAtBooking) > 0 ? ` · Default then: ${formatMoney(ledger.defaultPriceAtBooking)}` : ""}${Number(ledger.customPriceAtBooking) > 0 ? ` · Custom then: ${formatMoney(ledger.customPriceAtBooking)}` : ""}${differenceLabel} · Consumed: ${ledger.createdAt ? new Date(Number(ledger.createdAt)).toLocaleString() : "recorded"}`;
        }
        const deductionAudit = deductions.length
            ? `<small style="color:${deductions.length > 1 ? "#b91c1c" : "#166534"};font-weight:700;">${deductions.length > 1 ? `⚠ Duplicate deduction records: ${deductions.length}` : "Deduction records: 1"} — ${escapeHtml(deductions.map((entry) => `${entry.transactionId || "legacy"}: ${formatMoney(Math.abs(Number(entry.amount || 0)))}`).join(" | "))}</small>`
            : '<small>No deduction transaction found for this lesson.</small>';
        const refundState = booking.consumptionRefundedAt
            ? `<span class="student-lesson-record__refunded">Refunded ${escapeHtml(new Date(Number(booking.consumptionRefundedAt)).toLocaleString())}</span>`
            : (ledger && !booking.isFreeTrial ? `<button type="button" class="btn btn--outline btn--small student-lesson-record__refund" data-refund-booking-id="${escapeHtml(booking.id)}">Refund this deduction</button>` : "");
        return `<article class="student-lesson-record ${className}"><div class="student-lesson-record__heading"><strong>${escapeHtml(dateLabel)}</strong><span class="student-lesson-record__status">${escapeHtml(status)}</span></div><span>${escapeHtml(detail)}</span><dl class="student-lesson-record__details"><div><dt>Booking</dt><dd>${escapeHtml(booking.id)}</dd></div><div><dt>Accounting</dt><dd>${escapeHtml(accounting)}</dd></div></dl>${deductionAudit}${refundState}</article>`;
    }).join("");
}

function renderStudentFinancialHistory(student, ledgerRows = []) {
    const rows = (Array.isArray(student?.transactions) ? student.transactions : []).map((entry) => ({
        id: String(entry.id || ""), at: Number(entry.at || entry.createdAt || 0), amount: Number(entry.amount || 0),
        lessonDelta: Number(entry.lessonCreditAdjustment || 0), description: String(entry.description || "Balance adjustment"),
        balanceAfter: Number.isFinite(Number(entry.newBalance)) ? Number(entry.newBalance) : null,
    }));
    const known = new Set(rows.map((row) => row.id).filter(Boolean));
    ledgerRows.forEach((entry) => {
        const id = String(entry.transactionId || entry.id || "");
        if (!id || known.has(id)) return;
        const isRefund = String(entry.type || "") === "refund";
        rows.push({ id, at: Number(entry.createdAt || entry.at || 0), amount: (isRefund ? 1 : -1) * Math.abs(Number(entry.amount || 0)), lessonDelta: (isRefund ? 1 : -1) * Number(entry.lessonDeducted || 1), description: isRefund ? "Lesson deduction refunded" : "Lesson completed / balance deducted", balanceAfter: null });
    });
    rows.sort((a, b) => b.at - a.at);
    if (!rows.length) return '<div class="small-note">No financial activity recorded yet.</div>';
    return `<div class="student-financial-timeline">${rows.map((row) => {
        const modifier = row.amount > 0 || row.lessonDelta > 0 ? "is-credit" : row.amount < 0 || row.lessonDelta < 0 ? "is-debit" : "is-neutral";
        const money = row.amount ? `${row.amount > 0 ? "+" : "-"}${formatMoney(Math.abs(row.amount))}` : "";
        const lessons = row.lessonDelta ? `${row.lessonDelta > 0 ? "+" : ""}${row.lessonDelta} lesson${Math.abs(row.lessonDelta) === 1 ? "" : "s"}` : "";
        return `<div class="student-financial-entry ${modifier}"><div><strong>${escapeHtml(row.description)}</strong><time>${row.at ? escapeHtml(new Date(row.at).toLocaleString()) : "Date unavailable"}</time></div><div class="student-financial-entry__amount">${escapeHtml([money, lessons].filter(Boolean).join(" · ") || "Recorded")}${row.balanceAfter !== null ? `<small>Balance after: ${escapeHtml(formatMoney(row.balanceAfter))}</small>` : ""}</div></div>`;
    }).join("")}</div>`;
}

async function refundBookingConsumption(studentId, bookingId) {
    const bookingRef = window.db.collection("bookings").doc(bookingId);
    const consumeRef = window.db.collection("lessonBalanceTransactions").doc(`consume_${bookingId}`);
    const refundRef = window.db.collection("lessonBalanceTransactions").doc(`refund_${bookingId}`);
    const userRef = window.db.collection("users").doc(studentId);
    const accountingRef = window.db.collection("studentAccounting").doc(studentId);
    await window.db.runTransaction(async (transaction) => {
        const bookingSnap = await transaction.get(bookingRef);
        const consumeSnap = await transaction.get(consumeRef);
        const refundSnap = await transaction.get(refundRef);
        const userSnap = await transaction.get(userRef);
        const accountingSnap = await transaction.get(accountingRef);
        if (!bookingSnap.exists || !consumeSnap.exists || !userSnap.exists) throw new Error("The lesson deduction record was not found.");
        if (refundSnap.exists || bookingSnap.data()?.consumptionRefundedAt) return;
        const consume = consumeSnap.data() || {};
        if (String(consume.studentUid || "") !== String(studentId)) throw new Error("This deduction belongs to another student.");
        const packageRef = consume.packageId ? window.db.collection("lessonPackageEntitlements").doc(String(consume.packageId)) : null;
        const packageSnap = packageRef ? await transaction.get(packageRef) : null;
        const user = userSnap.data() || {};
        const accounting = accountingSnap.exists ? (accountingSnap.data() || {}) : {};
        const amount = Math.abs(Number(consume.amount || 0));
        const lessonDelta = Math.max(0, Number(consume.lessonDeducted || 0));
        const now = Date.now();
        const nextBalance = toMoneyValue(Number(accounting.balance || 0) + amount);
        const tx = { id: refundRef.id, at: now, amount, type: "refund", description: `Refunded lesson deduction: ${new Date(Number(bookingSnap.data()?.slot || now)).toLocaleString()}`, newBalance: nextBalance, lessonCreditAdjustment: lessonDelta, bookingId };
        transaction.set(accountingRef, { balance: nextBalance, transactions: window.firebase.firestore.FieldValue.arrayUnion(tx), financeUpdatedAt: now, updatedAt: now }, { merge: true });
        if (lessonDelta > 0) transaction.set(userRef, { lessonCredits: Math.max(0, Number(user.lessonCredits || 0)) + lessonDelta, updatedAt: window.firebase.firestore.FieldValue.serverTimestamp() }, { merge: true });
        if (packageRef && packageSnap?.exists) {
            const packageData = packageSnap.data() || {};
            transaction.set(packageRef, {
                remainingLessons: Math.min(Number(packageData.totalLessons || Infinity), Number(packageData.remainingLessons || 0) + lessonDelta),
                consumedLessons: Math.max(0, Number(packageData.consumedLessons || 0) - lessonDelta),
                remainingValueCents: Math.max(0, Number(packageData.remainingValueCents || 0) + Math.round(amount * 100)),
                status: "active",
                updatedAt: now,
            }, { merge: true });
        }
        transaction.set(refundRef, { bookingId, studentUid: studentId, amount, lessonDeducted: lessonDelta, type: "refund", originalTransactionId: consumeRef.id, createdAt: now });
        transaction.set(bookingRef, { consumptionRefundedAt: now, consumptionRefundTransactionId: refundRef.id, consumptionState: "refunded", reservationState: "refunded", updatedAt: now }, { merge: true });
    });
}

function getBookingSlotMs(value) {
    if (typeof value === "number") return value;
    if (value instanceof Date) return value.getTime();
    if (typeof value?.toMillis === "function") return value.toMillis();
    if (Number.isFinite(Number(value?.seconds))) return Number(value.seconds) * 1000;
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return numeric;
    const parsed = Date.parse(String(value || ""));
    return Number.isFinite(parsed) ? parsed : 0;
}

async function openStudentLessonsModal(student) {
    const modal = document.getElementById("studentLessonsModal");
    const content = document.getElementById("studentLessonsModalContent");
    const title = document.getElementById("studentLessonsModalTitle");
    const subtitle = document.getElementById("studentLessonsModalSubtitle");
    if (!modal || !content || !student?.id) return;
    title.textContent = `${student.name || "Student"}'s Lessons`;
    subtitle.textContent = student.email || "";
    content.innerHTML = '<div class="small-note">Loading lesson history...</div>';
    modal.classList.add("modal--open");
    modal.setAttribute("aria-hidden", "false");
    try {
        const uidSnapshot = await window.db.collection("bookings").where("studentUid", "==", student.id).limit(200).get();
        const queries = [Promise.resolve(uidSnapshot)];
        if (uidSnapshot.empty && student.email) queries.push(window.db.collection("bookings").where("email", "==", student.email).limit(200).get());
        if (uidSnapshot.empty && !student.email && student.name) queries.push(window.db.collection("bookings").where("name", "==", student.name).limit(200).get());
        const [snapshots, ledgerSnap, accountingSnap] = await Promise.all([
            Promise.all(queries),
            window.db.collection("lessonBalanceTransactions").where("studentUid", "==", student.id).limit(300).get(),
            window.db.collection("studentAccounting").doc(student.id).get(),
        ]);
        const deductionsByBooking = new Map();
        const seenTransactionIds = new Set();
        const addDeduction = (bookingId, entry) => {
            if (!bookingId) return;
            const transactionId = String(entry.transactionId || entry.id || "");
            if (transactionId && seenTransactionIds.has(transactionId)) return;
            if (transactionId) seenTransactionIds.add(transactionId);
            if (!deductionsByBooking.has(bookingId)) deductionsByBooking.set(bookingId, []);
            deductionsByBooking.get(bookingId).push(entry);
        };
        const ledgerRows = [];
        ledgerSnap.forEach((doc) => {
            const row = doc.data() || {};
            ledgerRows.push({ transactionId: doc.id, ...row });
            if (row.bookingId && String(row.type || "consume") === "consume") addDeduction(String(row.bookingId), { transactionId: doc.id, ...row });
        });
        const accountingData = accountingSnap.exists ? (accountingSnap.data() || {}) : {};
        (Array.isArray(student.transactions) ? student.transactions : []).forEach((transaction) => {
            const transactionId = String(transaction?.id || "");
            const inferredBookingId = String(transaction?.bookingId || transactionId.match(/^consume_(.+)$/)?.[1] || transactionId.match(/^tx_(.+)_charge$/)?.[1] || "");
            if (inferredBookingId) addDeduction(inferredBookingId, { transactionId, ...transaction, source: "student-accounting" });
        });
        const rowMap = new Map();
        const normalizedEmail = String(student.email || "").trim().toLowerCase();
        const normalizedName = String(student.name || "").trim().toLowerCase();
        snapshots.forEach((snapshot) => snapshot.forEach((doc) => {
            const row = doc.data() || {};
            const matchesUid = String(row.studentUid || "") === String(student.id);
            const matchesEmail = normalizedEmail && String(row.email || row.studentEmail || "").trim().toLowerCase() === normalizedEmail;
            const matchesLegacyName = !row.studentUid && normalizedName && String(row.name || row.studentName || "").trim().toLowerCase() === normalizedName;
            if (matchesUid || matchesEmail || matchesLegacyName) rowMap.set(doc.id, { id: doc.id, ...row });
        }));
        const now = Date.now();
        const rows = Array.from(rowMap.values()).map((row) => {
            const deductions = deductionsByBooking.get(row.id) || [];
            return { ...row, deductions, accounting: deductions[0] || null };
        }).sort((a, b) => getBookingSlotMs(a.slot) - getBookingSlotMs(b.slot));
        const canceled = rows.filter((row) => String(row.status || "").toLowerCase() === "canceled").reverse();
        const upcoming = rows.filter((row) => {
            const status = String(row.status || "booked").toLowerCase();
            return status !== "canceled" && status !== "completed" && !isLessonHistorical(row, now);
        });
        const taken = rows.filter((row) => {
            const status = String(row.status || "booked").toLowerCase();
            return status !== "canceled" && (status === "completed" || isLessonHistorical(row, now));
        }).reverse();
        const duplicateDeductions = rows.filter((row) => Array.isArray(row.deductions) && row.deductions.length > 1);
        const deductionAuditAlert = duplicateDeductions.length
            ? `<div class="status-line is-error" style="margin-bottom:12px;"><strong>⚠ Duplicate deduction detected</strong><br>${escapeHtml(duplicateDeductions.map((row) => `Booking ${row.id}: ${row.deductions.length} records`).join(" · "))}</div>`
            : '<div class="small-note" style="margin-bottom:12px;">Deduction audit: no booking has more than one unique deduction transaction.</div>';
        content.innerHTML = `
            ${deductionAuditAlert}
            <div class="student-lessons-summary"><div><strong>${upcoming.length}</strong><span>Upcoming</span></div><div><strong>${taken.length}</strong><span>Taken</span></div><div><strong>${canceled.length}</strong><span>Canceled</span></div></div>
            <section class="student-financial-history"><div class="student-financial-history__head"><div><span>Financial record</span><h4>Balance & lesson activity</h4></div><small>Credits, payments, deductions and refunds with their recorded dates.</small></div>${renderStudentFinancialHistory({ ...student, transactions: accountingData.transactions || student.transactions || [] }, ledgerRows)}</section>
            <div class="student-lessons-groups">
                <section class="student-lessons-group"><h4>Upcoming Lessons</h4>${renderStudentLessonRecords(upcoming, "")}</section>
                <section class="student-lessons-group"><h4>Taken Lessons</h4>${renderStudentLessonRecords(taken, "student-lesson-record--taken")}</section>
                <section class="student-lessons-group"><h4>Canceled Lessons</h4>${renderStudentLessonRecords(canceled, "student-lesson-record--canceled")}</section>
            </div>`;
        content.querySelectorAll("[data-refund-booking-id]").forEach((button) => {
            button.addEventListener("click", async () => {
                if (!(await showAppConfirm("Return this lesson's money and lesson credit to the student?", { title: "Refund Deduction", confirmText: "Refund" }))) return;
                button.disabled = true;
                button.textContent = "Refunding...";
                try {
                    await refundBookingConsumption(student.id, button.dataset.refundBookingId);
                    await openStudentLessonsModal(state.studentCache.get(student.id) || student);
                    await refreshTeacherStudents();
                } catch (error) {
                    button.disabled = false;
                    button.textContent = "Refund this deduction";
                    showAppToast(error.message || "Could not refund this deduction.", "error");
                }
            });
        });
    } catch (error) {
        content.innerHTML = `<div class="status-line is-error">${escapeHtml(error.message || "Could not load lesson history.")}</div>`;
    }
}

function confirmStudentCancellation(booking) {
    const modal = document.getElementById("studentCancelConfirmModal");
    const message = document.getElementById("studentCancelConfirmMessage");
    const charge = document.getElementById("studentCancelConfirmCharge");
    if (!modal || !message || !charge) return showAppConfirm("Cancel this lesson?", { title: "Cancel Lesson", confirmText: "Cancel Lesson", danger: true });
    const hoursRemaining = (Number(booking?.slot || 0) - Date.now()) / 3600000;
    const lateCharge = booking?.isFreeTrial !== true && hoursRemaining < 12;
    message.textContent = `Lesson scheduled for ${new Date(Number(booking?.slot || 0)).toLocaleString()}.`;
    charge.classList.toggle("is-free", !lateCharge);
    charge.textContent = lateCharge
        ? "Late cancellation: one lesson credit will be deducted. Do you want to continue?"
        : "This cancellation is outside the 12-hour charge window. No lesson credit will be deducted.";
    modal.classList.add("modal--open");
    modal.setAttribute("aria-hidden", "false");
    return new Promise((resolve) => {
        const finish = (answer) => { modal.classList.remove("modal--open"); modal.setAttribute("aria-hidden", "true"); resolve(answer); };
        modal.querySelectorAll("[data-cancel-confirm]").forEach((button) => { button.onclick = () => finish(button.dataset.cancelConfirm === "yes"); });
    });
}

async function refreshTeacherStudents() {
    if (!els.teacherStudentsList) return;
    els.teacherStudentsList.innerHTML = "<div class=\"small-note\">Loading students...</div>";
    state.studentCache.clear();
    try {
        state.teacherStudentsLastRefreshAt = Date.now();
        const privatePricingSnap = await window.db.collection("teacherAccountingSettings").doc("primary").get();
        const storedDefaultPrice = privatePricingSnap.exists ? toMoneyValue(privatePricingSnap.data()?.defaultLessonPrice) : 0;
        if (storedDefaultPrice > 0) state.profileSettings.rateText = `$${storedDefaultPrice}`;
        const configuredDefaultPrice = storedDefaultPrice || getConfiguredLessonPrice();
        if (configuredDefaultPrice > 0 && storedDefaultPrice <= 0) {
            await window.db.collection("teacherAccountingSettings").doc("primary").set({
                defaultLessonPrice: configuredDefaultPrice,
                currency: "USD",
                updatedAt: Date.now(),
            }, { merge: true });
        }
        const migrationMarkerSnap = await window.db.collection("accountingMigration").doc("primary").get();
        const migrationAlreadyComplete = migrationMarkerSnap.exists && migrationMarkerSnap.data()?.complete === true;
        if (!state.privateAccountingMigrated && !migrationAlreadyComplete) {
            await migrateLegacyBookingAccounting();
            state.privateAccountingMigrated = true;
        } else if (migrationAlreadyComplete) {
            state.privateAccountingMigrated = true;
        }
        const [snap, accountingSnap, creditClaimsSnap, futureBookingsSnap] = await Promise.all([
            window.db.collection("users").where("role", "==", "student").get(),
            window.db.collection("studentAccounting").limit(2000).get(),
            window.db.collection("lessonCreditClaims").limit(5000).get(),
            window.db.collection("bookings").where("slot", ">", Date.now()).orderBy("slot", "asc").limit(500).get(),
        ]);
        const accountingByStudent = new Map();
        accountingSnap.forEach((doc) => accountingByStudent.set(doc.id, doc.data() || {}));
        const reservedByStudent = new Map();
        const pendingLateCancellationByStudent = new Map();
        const futureBookingById = new Map();
        futureBookingsSnap.forEach((doc) => futureBookingById.set(doc.id, doc.data() || {}));
        const claimedBookingIds = new Set();
        creditClaimsSnap.forEach((doc) => {
            const claim = doc.data() || {};
            if (!claim.studentUid || claim.state !== "reserved") return;
            if (claim.bookingId) claimedBookingIds.add(claim.bookingId);
            const linkedBooking = claim.bookingId ? futureBookingById.get(claim.bookingId) : null;
            if (linkedBooking && String(linkedBooking.status || "booked").toLowerCase() === "canceled") {
                if (isChargeableLateCancellation(linkedBooking, STUDENT_CHANGE_CUTOFF_MS) && linkedBooking.lessonConsumed !== true && !linkedBooking.balanceChargedAt) {
                    pendingLateCancellationByStudent.set(claim.studentUid, Number(pendingLateCancellationByStudent.get(claim.studentUid) || 0) + 1);
                }
                return;
            }
            reservedByStudent.set(claim.studentUid, Number(reservedByStudent.get(claim.studentUid) || 0) + 1);
        });
        // Compatibility for teacher-created bookings saved before teacher
        // scheduling began creating lessonCreditClaims.
        futureBookingsSnap.forEach((doc) => {
            if (claimedBookingIds.has(doc.id)) return;
            const booking = doc.data() || {};
            if (!booking.studentUid || booking.isFreeTrial === true || String(booking.status || "booked").toLowerCase() === "canceled" || booking.lessonConsumed === true) return;
            reservedByStudent.set(booking.studentUid, Number(reservedByStudent.get(booking.studentUid) || 0) + 1);
        });
        const students = [];
        const migrations = [];
        snap.forEach((doc) => {
            const profile = doc.data() || {};
            const accounting = accountingByStudent.get(doc.id) || {};
            const storedLessonCredits = Math.max(0, Math.floor(Number(accounting.lessonCredits ?? profile.lessonCredits ?? 0)));
            const pendingLateCancellations = Number(pendingLateCancellationByStudent.get(doc.id) || 0);
            const hasLegacyFinance = ["balance", "lessonPrice", "totalPaid", "transactions"].some((key) => Object.prototype.hasOwnProperty.call(profile, key));
            if (hasLegacyFinance) migrations.push({ id: doc.id, profile, accounting });
            students.push({
                id: doc.id,
                ...profile,
                ...accounting,
                lessonCredits: storedLessonCredits,
                displayLessonCredits: Math.max(0, storedLessonCredits - pendingLateCancellations),
                registeredAt: profile.createdAt ?? accounting.createdAt ?? null,
                reservedLessons: Number(reservedByStudent.get(doc.id) || 0),
            });
        });
        if (!migrationAlreadyComplete) {
            if (migrations.length) await migrateLegacyStudentAccounting(migrations);
            await window.db.collection("accountingMigration").doc("primary").set({
                complete: true,
                completedAt: Date.now(),
                studentCount: students.length,
                updatedAt: Date.now(),
            }, { merge: true });
        }
        students.sort((a, b) => {
            const timeDiff = getStudentRegisteredAtMs(b) - getStudentRegisteredAtMs(a);
            if (timeDiff !== 0) return timeDiff;
            return String(a.name || a.email || "").localeCompare(String(b.name || b.email || ""));
        });
        state.studentsCache = students;
        await syncPublicStudentCounts(students).catch((error) => console.warn("Could not update the public student counts.", error));
        updateTeacherOverviewStats();
        if (!students.length) {
            els.teacherStudentsList.innerHTML = "<div class=\"small-note\">No students yet.</div>";
            return;
        }
        els.teacherStudentsList.innerHTML = students.map((student) => {
            state.studentCache.set(student.id, student);
            const lessonPrice = toMoneyValue(student.customLessonPrice);
            const remainingLessons = Math.max(0, Math.floor(Number(student.displayLessonCredits ?? student.lessonCredits ?? 0)));
            const reservedLessons = Math.max(0, Math.floor(Number(student.reservedLessons || 0)));
            const availableLessons = student.allowOverdraft === true ? "Unlimited" : Math.max(0, remainingLessons - reservedLessons);
            return buildTeacherStudentCardHtml(student, {
                availableLessons,
                reservedLessons,
                remainingLessons,
                lessonPrice,
                priceHintHtml: "Leave at 0 to use the regular lesson price.",
                packageRepairNeeded: false,
                creditedPackageLessons: 0,
                priceCardFirst: true,
            });
        }).join("");
    } catch (error) {
        console.error("Could not load students.", error);
        const permissionHint = error?.code === "permission-denied"
            ? " Deploy the latest firestore.rules first, then reload the teacher dashboard to run the private-accounting migration."
            : "";
        els.teacherStudentsList.innerHTML = `<div class="small-note">Unable to load students.${escapeHtml(permissionHint)}</div>`;
    }
}

async function migrateLegacyBookingAccounting() {
    const snapshot = await window.db.collection("bookings").limit(2000).get();
    const legacy = snapshot.docs.filter((doc) => {
        const row = doc.data() || {};
        return Object.prototype.hasOwnProperty.call(row, "lessonPrice") || Object.prototype.hasOwnProperty.call(row, "chargedAmount") || (row.history || []).some((item) => Object.prototype.hasOwnProperty.call(item || {}, "amount"));
    });
    for (let offset = 0; offset < legacy.length; offset += 150) {
        const batch = window.db.batch();
        legacy.slice(offset, offset + 150).forEach((doc) => {
            const booking = doc.data() || {};
            const effectivePrice = toMoneyValue(booking.lessonPrice || booking.chargedAmount);
            batch.set(window.db.collection("bookingAccounting").doc(doc.id), {
                bookingId: doc.id,
                studentUid: booking.studentUid || "",
                effectivePrice: effectivePrice || null,
                currency: "USD",
                pricingSource: effectivePrice > 0 ? "legacy-snapshot" : "legacy-unavailable",
                defaultPriceAtBooking: null,
                customPriceAtBooking: null,
                capturedAt: Number(booking.createdAt || booking.consumedAt || Date.now()),
                migratedAt: Date.now(),
            }, { merge: true });
            batch.set(doc.ref, {
                lessonPrice: window.firebase.firestore.FieldValue.delete(),
                chargedAmount: window.firebase.firestore.FieldValue.delete(),
                history: Array.isArray(booking.history) ? booking.history.map(({ amount, ...item }) => item) : [],
                updatedAt: Number(booking.updatedAt || Date.now()),
            }, { merge: true });
        });
        await batch.commit();
    }
}

async function migrateLegacyStudentAccounting(records) {
    const financialKeys = ["balance", "lessonPrice", "totalPaid", "transactions", "financeUpdatedAt"];
    for (let offset = 0; offset < records.length; offset += 200) {
        const batch = window.db.batch();
        records.slice(offset, offset + 200).forEach(({ id, profile, accounting }) => {
            const privateData = {
                balance: toMoneyValue(accounting.balance ?? profile.balance),
                customLessonPrice: toMoneyValue(accounting.customLessonPrice ?? profile.lessonPrice),
                totalPaid: toMoneyValue(accounting.totalPaid ?? profile.totalPaid),
                transactions: Array.isArray(accounting.transactions) ? accounting.transactions : (Array.isArray(profile.transactions) ? profile.transactions : []),
                migratedAt: Date.now(),
                updatedAt: Date.now(),
            };
            batch.set(window.db.collection("studentAccounting").doc(id), privateData, { merge: true });
            const publicPatch = {};
            financialKeys.forEach((key) => { if (Object.prototype.hasOwnProperty.call(profile, key)) publicPatch[key] = window.firebase.firestore.FieldValue.delete(); });
            if (!Number.isFinite(Number(profile.lessonCredits))) {
                const price = privateData.customLessonPrice || getConfiguredLessonPrice();
                publicPatch.lessonCredits = price > 0 ? Math.max(0, Math.floor(privateData.balance / price)) : 0;
            }
            publicPatch.updatedAt = window.firebase.firestore.FieldValue.serverTimestamp();
            batch.set(window.db.collection("users").doc(id), publicPatch, { merge: true });
        });
        await batch.commit();
    }
}

async function saveStudentFinance(studentId, balance, lessonPrice, accessData = {}) {
    const userRef = window.db.collection("users").doc(studentId);
    const accountingRef = window.db.collection("studentAccounting").doc(studentId);
    const accountingSnap = await accountingRef.get();
    const userData = accountingSnap.exists ? (accountingSnap.data() || {}) : {};

    const oldBalance = Number(userData.balance || 0);
    const newBalance = toMoneyValue(balance);
    const diff = newBalance - oldBalance;
    const lessonCreditAdjustment = Number.isFinite(Number(accessData.lessonCreditAdjustment))
        ? Math.trunc(Number(accessData.lessonCreditAdjustment))
        : 0;
    const now = Date.now();
    const countsAsPayment = accessData.adjustmentType === "payment";

    const privateUpdate = {
        balance: newBalance,
        customLessonPrice: toMoneyValue(lessonPrice),
        financeUpdatedAt: now,
        updatedAt: now,
    };
    const updateData = {
        courseAccess: accessData.courseAccess === true,
        accessType: accessData.courseAccess ? (accessData.accessType || "lifetime") : "none",
        accessProduct: accessData.courseAccess ? "palestinian-arabic-starter" : "",
        paymentStatus: accessData.paymentStatus || "none",
        paymentNote: (accessData.paymentNote || "").trim().slice(0, 300),
        courseAccessRequested: accessData.courseAccess ? false : accessData.courseAccessRequested === true,
        ...(accessData.assignedPackage ? { assignedPackage: accessData.assignedPackage } : {}),
        ...(validPrice(lessonPrice) || validPrice(getConfiguredLessonPrice()) ? { lessonUnitPrice: validPrice(lessonPrice) || validPrice(getConfiguredLessonPrice()) } : {}),
        courseAccessUpdatedAt: now,
        updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
    };

    if (typeof accessData.allowOverdraft !== "undefined") {
        updateData.allowOverdraft = accessData.allowOverdraft === true;
    }

    if (typeof accessData.reviewRequested !== "undefined") {
        updateData.reviewRequested = accessData.reviewRequested === true;
        updateData.reviewRequestedAt = accessData.reviewRequested ? now : null;
    }

    if (Number.isFinite(accessData.lessonCredits)) {
        updateData.lessonCredits = Math.max(0, Math.floor(accessData.lessonCredits));
    }
    if (Number.isFinite(accessData.totalPaid)) {
        privateUpdate.totalPaid = Math.max(0, toMoneyValue(accessData.totalPaid));
    }

    if (diff !== 0 || lessonCreditAdjustment !== 0) {
        const txDesc = diff > 0
            ? `📥 Balance Credited: +$${diff.toFixed(2)}${accessData.paymentNote ? ` (${accessData.paymentNote})` : ""}`
            : diff < 0
                ? `📤 Balance Adjusted: -$${Math.abs(diff).toFixed(2)}`
                : `Lesson credits adjusted: ${lessonCreditAdjustment > 0 ? "+" : ""}${lessonCreditAdjustment}`;

        const tx = {
            id: `tx_${now}_${Math.random().toString(36).substr(2, 5)}`,
            at: now,
            amount: diff,
            type: diff > 0 ? "credit" : diff < 0 ? "charge" : "lesson-credit-adjustment",
            description: txDesc,
            newBalance,
            lessonCreditAdjustment,
            lessonCreditsAfter: Number.isFinite(Number(accessData.lessonCredits))
                ? Math.max(0, Math.floor(Number(accessData.lessonCredits)))
                : null,
        };
        privateUpdate.transactions = window.firebase.firestore.FieldValue.arrayUnion(tx);
    }

    const teacherRef = window.db.collection("teachers").doc(state.teacherUser.uid);
    await window.db.runTransaction(async (transaction) => {
        const teacherSnap = await transaction.get(teacherRef);
        transaction.set(userRef, updateData, { merge: true });
        transaction.set(accountingRef, privateUpdate, { merge: true });
        if (diff !== 0 && countsAsPayment) {
            const teacherData = teacherSnap.exists ? (teacherSnap.data() || {}) : {};
            const currentRevenue = Number.isFinite(Number(teacherData.revenueTotal))
                ? Number(teacherData.revenueTotal)
                : 0;
            transaction.set(teacherRef, {
                revenueTotal: currentRevenue + diff,
                revenueUpdatedAt: now,
            }, { merge: true });
        }
    });
    if (diff !== 0 && countsAsPayment) {
        state.teacherRevenueTotal = Number(state.teacherRevenueTotal ?? 0) + diff;
    }
    updateTeacherOverviewStats();
}

async function approveStudentPackage(studentId, student, packageLessons, packageAmount) {
    const lessons = Math.max(1, Math.floor(Number(packageLessons || 0)));
    const amount = toMoneyValue(packageAmount);
    if (!studentId || lessons < 1 || amount <= 0) throw new Error("Package lessons and amount are required.");

    const requestAt = Math.max(1, Math.floor(Number(student.courseAccessRequestedAt || Date.now())));
    const packageId = `pkg_${studentId}_${requestAt}`;
    const userRef = window.db.collection("users").doc(studentId);
    const accountingRef = window.db.collection("studentAccounting").doc(studentId);
    const entitlementRef = window.db.collection("lessonPackageEntitlements").doc(packageId);
    const teacherRef = window.db.collection("teachers").doc(state.teacherUser.uid);
    const now = Date.now();
    let alreadyApproved = false;

    await window.db.runTransaction(async (transaction) => {
        const userSnap = await transaction.get(userRef);
        const accountingSnap = await transaction.get(accountingRef);
        const entitlementSnap = await transaction.get(entitlementRef);
        const teacherSnap = await transaction.get(teacherRef);
        if (!userSnap.exists) throw new Error("Student account was not found.");
        if (entitlementSnap.exists) {
            alreadyApproved = true;
            return;
        }

        const freshStudent = userSnap.data() || {};
        const accounting = accountingSnap.exists ? (accountingSnap.data() || {}) : {};
        const teacher = teacherSnap.exists ? (teacherSnap.data() || {}) : {};
        const oldBalance = toMoneyValue(accounting.balance);
        const newBalance = toMoneyValue(oldBalance + amount);
        const currentCredits = Math.max(0, Math.floor(Number(freshStudent.lessonCredits || 0)));
        const amountPaidCents = Math.round(amount * 100);
        const tx = {
            id: `package_${packageId}`,
            at: now,
            amount,
            type: "package-payment",
            description: `Package approved: ${lessons} lessons for ${formatMoney(amount)}`,
            newBalance,
            lessonCreditAdjustment: lessons,
            lessonCreditsAfter: currentCredits + lessons,
            packageId,
        };

        transaction.set(entitlementRef, {
            packageId,
            studentUid: studentId,
            label: String(student.requestedPackage || `${lessons} lessons`).slice(0, 180),
            totalLessons: lessons,
            remainingLessons: lessons,
            consumedLessons: 0,
            amountPaid: amount,
            amountPaidCents,
            remainingValueCents: amountPaidCents,
            currency: "USD",
            status: "active",
            requestCreatedAt: requestAt,
            createdAt: now,
            updatedAt: now,
        });
        transaction.set(userRef, {
            lessonCredits: currentCredits + lessons,
            assignedPackage: { label: String(student.requestedPackage || `${lessons} lessons`).slice(0, 180), lessons, price: amount, unitPrice: amount / lessons },
            courseAccessRequested: false,
            paymentStatus: "approved",
            paymentNote: `Package approved: ${lessons} lessons for ${formatMoney(amount)}`,
            updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
        }, { merge: true });
        transaction.set(accountingRef, {
            balance: newBalance,
            totalPaid: toMoneyValue(accounting.totalPaid) + amount,
            transactions: window.firebase.firestore.FieldValue.arrayUnion(tx),
            financeUpdatedAt: now,
            updatedAt: now,
        }, { merge: true });
        transaction.set(teacherRef, {
            revenueTotal: toMoneyValue(teacher.revenueTotal) + amount,
            revenueUpdatedAt: now,
        }, { merge: true });
    });

    if (!alreadyApproved) state.teacherRevenueTotal = Number(state.teacherRevenueTotal || 0) + amount;
    updateTeacherOverviewStats();
    return { packageId, alreadyApproved };
}

async function markStudentTrialUsed(studentId) {
    if (!studentId) throw new Error("Choose a student first.");
    await window.db.collection("users").doc(studentId).set({
        trialUsed: true,
        trialUsedAt: Date.now(),
        updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
}

async function resetStudentFreeTrial(studentId) {
    if (!studentId) throw new Error("Choose a student first.");
    const batch = window.db.batch();
    batch.set(window.db.collection("users").doc(studentId), {
        trialUsed: false,
        trialUsedAt: window.firebase.firestore.FieldValue.delete(),
        updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
    }, { merge: true });
    batch.delete(window.db.collection("trialClaims").doc(studentId));
    await batch.commit();
}

async function deleteStudentProfile(studentId) {
    await window.db.collection("users").doc(studentId).delete();
    state.studentCache.delete(studentId);
}

async function loadBalanceChargeCandidates(now) {
    const docsById = new Map();
    const addDocs = (snap) => {
        snap.forEach((doc) => {
            docsById.set(doc.id, doc);
        });
    };

    try {
        const recentPastCutoff = now - 14 * 24 * 60 * 60 * 1000;
        const pastSnap = await window.db
            .collection("bookings")
            .where("slot", ">=", recentPastCutoff)
            .where("slot", "<=", now)
            .orderBy("slot", "desc")
            .limit(100)
            .get();
        addDocs(pastSnap);
    } catch {
        const fallbackSnap = await window.db
            .collection("bookings")
            .orderBy("slot", "desc")
            .limit(100)
            .get();
        addDocs(fallbackSnap);
    }

    try {
        const canceledSnap = await window.db.collection("bookings")
            .where("status", "==", "canceled")
            .orderBy("slot", "desc")
            .limit(50)
            .get();
        addDocs(canceledSnap);
    } catch {
        try {
            const canceledFallback = await window.db.collection("bookings")
                .where("status", "==", "canceled")
                .limit(50)
                .get();
            addDocs(canceledFallback);
        } catch {
            // The regular query still handles completed lessons if an old
            // deployment temporarily rejects the optional cancellation query.
        }
    }

    return Array.from(docsById.values());
}

async function reconcileStudentBalances(priorityBookingIds = []) {
    const docs = await loadBalanceChargeCandidates(Date.now());
    const docsById = new Map(docs.map((doc) => [doc.id, doc]));
    for (const bookingId of priorityBookingIds) {
        if (!bookingId || docsById.has(bookingId)) continue;
        const priorityDoc = await window.db.collection("bookings").doc(bookingId).get();
        if (priorityDoc.exists) {
            docs.push(priorityDoc);
            docsById.set(priorityDoc.id, priorityDoc);
        }
    }
    let chargedCount = 0;
    const missingPrice = new Set();
    for (const doc of docs) {
        const initialBooking = doc.data() || {};
        const initialStatus = String(initialBooking.status || "booked").toLowerCase();
        const lessonEndAt = getLessonEndAt(initialBooking);
        const initialLateCancellation = isChargeableLateCancellation(initialBooking, STUDENT_CHANGE_CUTOFF_MS);
        if (!initialBooking.studentUid || (initialStatus === "canceled" && !initialLateCancellation) || (!initialLateCancellation && initialStatus !== "completed" && lessonEndAt > Date.now())) continue;

        const bookingRef = window.db.collection("bookings").doc(doc.id);
        const userRef = window.db.collection("users").doc(initialBooking.studentUid);
        const studentAccountingRef = window.db.collection("studentAccounting").doc(initialBooking.studentUid);
        const bookingAccountingRef = window.db.collection("bookingAccounting").doc(doc.id);
        const ledgerRef = window.db.collection("lessonBalanceTransactions").doc(`consume_${doc.id}`);
        const existingLedger = await ledgerRef.get();
        if (existingLedger.exists) continue;
        let claimRefs = [];
        if (initialBooking.reservationClaimId) {
            claimRefs = [window.db.collection("lessonCreditClaims").doc(initialBooking.reservationClaimId)];
        } else {
            const claims = await window.db.collection("lessonCreditClaims")
                .where("studentUid", "==", initialBooking.studentUid)
                .where("bookingId", "==", doc.id)
                .limit(5)
                .get();
            claimRefs = claims.docs.map((claimDoc) => claimDoc.ref);
        }
        const packageEntitlementSnap = initialBooking.isFreeTrial === true
            ? null
            : await window.db.collection("lessonPackageEntitlements")
                .where("studentUid", "==", initialBooking.studentUid)
                .limit(50)
                .get();
        const packageRefs = packageEntitlementSnap
            ? packageEntitlementSnap.docs
                .sort((a, b) => Number(a.data()?.createdAt || 0) - Number(b.data()?.createdAt || 0))
                .map((packageDoc) => packageDoc.ref)
            : [];

        let consumed = false;
        let missingLessonPrice = false;
        await window.db.runTransaction(async (transaction) => {
            const bookingSnap = await transaction.get(bookingRef);
            const ledgerSnap = await transaction.get(ledgerRef);
            const studentSnap = await transaction.get(userRef);
            const studentAccountingSnap = await transaction.get(studentAccountingRef);
            const bookingAccountingSnap = await transaction.get(bookingAccountingRef);
            const claimSnaps = [];
            for (const claimRef of claimRefs) claimSnaps.push(await transaction.get(claimRef));
            const packageSnaps = [];
            for (const packageRef of packageRefs) packageSnaps.push(await transaction.get(packageRef));
            if (!bookingSnap.exists || ledgerSnap.exists || !studentSnap.exists) return;

            const booking = bookingSnap.data() || {};
            if (!shouldConsumeLesson(booking, Date.now(), ledgerSnap.exists)) return;
            const lateCancellation = isChargeableLateCancellation(booking, STUDENT_CHANGE_CUTOFF_MS);

            const student = studentSnap.data() || {};
            const studentAccounting = studentAccountingSnap.exists ? (studentAccountingSnap.data() || {}) : {};
            const priceSnapshot = bookingAccountingSnap.exists ? (bookingAccountingSnap.data() || {}) : {};
            const isFreeTrial = booking.isFreeTrial === true;
            let lessonPrice = isFreeTrial ? 0 : toMoneyValue(priceSnapshot.effectivePrice);
            let packageEntitlement = null;
            let packageEntitlementRef = null;
            if (!isFreeTrial) {
                const packageIndex = packageSnaps.findIndex((packageSnap) => {
                    if (!packageSnap.exists) return false;
                    const value = packageSnap.data() || {};
                    return String(value.status || "active") === "active" && Number(value.remainingLessons || 0) > 0;
                });
                if (packageIndex >= 0) {
                    packageEntitlement = packageSnaps[packageIndex].data() || {};
                    packageEntitlementRef = packageRefs[packageIndex];
                    lessonPrice = getPackageLessonChargeCents(
                        packageEntitlement.amountPaidCents,
                        packageEntitlement.totalLessons,
                        packageEntitlement.consumedLessons
                    ) / 100;
                }
            }
            if (!isFreeTrial && lessonPrice <= 0) {
                missingLessonPrice = true;
                return;
            }

            const consumedAt = Date.now();
            const nextBalance = toMoneyValue(studentAccounting.balance) - lessonPrice;
            const balanceTransaction = {
                id: ledgerRef.id,
                at: consumedAt,
                amount: -lessonPrice,
                type: isFreeTrial ? "trial" : (lateCancellation ? "late-cancel" : "charge"),
                description: isFreeTrial ? "First free lesson" : (lateCancellation ? `Late cancellation deduction: ${new Date(booking.slot).toLocaleString()}` : `Lesson deduction: ${new Date(booking.slot).toLocaleString()}`),
                newBalance: nextBalance,
                bookingId: doc.id,
                packageId: packageEntitlement?.packageId || null,
            };
            const accountingUpdate = {
                balance: nextBalance,
                transactions: window.firebase.firestore.FieldValue.arrayUnion(balanceTransaction),
                financeUpdatedAt: consumedAt,
                updatedAt: consumedAt,
            };
            const studentUpdate = { updatedAt: window.firebase.firestore.FieldValue.serverTimestamp() };
            if (Object.prototype.hasOwnProperty.call(student, "lessonCredits") && !isFreeTrial) {
                studentUpdate.lessonCredits = Math.max(0, Number(student.lessonCredits || 0) - 1);
            }
            transaction.set(userRef, studentUpdate, { merge: true });
            transaction.set(studentAccountingRef, accountingUpdate, { merge: true });
            if (packageEntitlementRef && packageEntitlement) {
                const chargeCents = Math.round(lessonPrice * 100);
                const nextRemainingLessons = Math.max(0, Number(packageEntitlement.remainingLessons || 0) - 1);
                transaction.set(packageEntitlementRef, {
                    remainingLessons: nextRemainingLessons,
                    consumedLessons: Math.min(Number(packageEntitlement.totalLessons || 0), Number(packageEntitlement.consumedLessons || 0) + 1),
                    remainingValueCents: Math.max(0, Number(packageEntitlement.remainingValueCents || 0) - chargeCents),
                    status: nextRemainingLessons > 0 ? "active" : "consumed",
                    updatedAt: consumedAt,
                }, { merge: true });
                transaction.set(bookingAccountingRef, {
                    bookingId: doc.id,
                    studentUid: booking.studentUid,
                    effectivePrice: lessonPrice,
                    currency: "USD",
                    pricingSource: "package",
                    packageId: packageEntitlement.packageId || packageEntitlementRef.id,
                    packageTotalLessons: Number(packageEntitlement.totalLessons || 0),
                    packageAmountPaid: toMoneyValue(Number(packageEntitlement.amountPaidCents || 0) / 100),
                    capturedAt: consumedAt,
                }, { merge: true });
            }
            transaction.set(bookingRef, {
                lessonConsumed: true,
                consumedAt,
                balanceChargedAt: consumedAt,
                chargeReason: isFreeTrial ? "free-trial" : (lateCancellation ? "late-cancel" : "lesson"),
                balanceTransactionId: ledgerRef.id,
                reservationState: "consumed",
                updatedAt: consumedAt,
                history: window.firebase.firestore.FieldValue.arrayUnion({
                    at: consumedAt,
                    action: lateCancellation ? "late-cancellation-consumed" : "lesson-consumed",
                    by: "teacher",
                }),
            }, { merge: true });
            transaction.set(ledgerRef, {
                bookingId: doc.id,
                studentUid: booking.studentUid,
                amount: lessonPrice,
                currency: priceSnapshot.currency || "USD",
                pricingSource: packageEntitlement ? "package" : (priceSnapshot.pricingSource || (isFreeTrial ? "free-trial" : "legacy-unavailable")),
                packageId: packageEntitlement?.packageId || null,
                defaultPriceAtBooking: priceSnapshot.defaultPriceAtBooking ?? null,
                customPriceAtBooking: priceSnapshot.customPriceAtBooking ?? null,
                priceSnapshotCapturedAt: priceSnapshot.capturedAt || 0,
                lessonDeducted: isFreeTrial ? 0 : 1,
                type: "consume",
                createdAt: consumedAt,
            });
            claimRefs.forEach((claimRef, index) => {
                if (claimSnaps[index]?.exists) transaction.delete(claimRef);
            });
            // Past interval claims use absolute timestamps and cannot block a
            // future booking. Keep them to avoid 10+ unnecessary deletes for
            // every completed lesson. Cancel/reschedule still releases claims.
            consumed = true;
        });
        if (missingLessonPrice) missingPrice.add(initialBooking.studentUid);
        if (consumed) chargedCount += 1;
    }
    return { chargedCount, missingPriceCount: missingPrice.size };
}

function updateEmailQuotaUi(result) {
    if (!els.appsScriptEmailQuota || !els.appsScriptEmailQuotaValue) return;
    if (!result?.success || !Number.isFinite(Number(result.emailQuotaRemaining))) {
        els.appsScriptEmailQuota.hidden = false;
        els.appsScriptEmailQuotaValue.textContent = "Unavailable";
        els.appsScriptEmailQuota.title = result?.message || "Connect and test Apps Script to load the email quota.";
        return;
    }
    els.appsScriptEmailQuota.hidden = false;
    els.appsScriptEmailQuotaValue.textContent = String(Number(result.emailQuotaRemaining));
    els.appsScriptEmailQuota.title = result?.resetWindow || "Remaining daily email recipients reported by Google Apps Script.";
}

async function refreshAppsScriptEmailQuota({ silent = true } = {}) {
    if (typeof window.getAppsScriptEmailQuota !== "function") return null;
    const result = await window.getAppsScriptEmailQuota();
    updateEmailQuotaUi(result);
    if (!silent) {
        setStatus(
            els.appsScriptMsg,
            result?.success ? "Email quota refreshed." : (result?.message || "Could not load email quota."),
            result?.success ? "success" : "error"
        );
    }
    return result;
}

async function refreshGoogleCalendarStatus() {
    if (!state.teacherUser || state.teacherRole !== "teacher") {
        setStatus(els.googleCalendarStatus, "Sign in as a teacher to manage Google Calendar.");
        return;
    }
    const persistentConnected = state.busySyncReady === true;
    let browserConnected = false;
    if (!persistentConnected) {
        await ensureGoogleCalendarModuleLoaded();
        browserConnected = await window.isGoogleCalendarConnected?.();
    }
    const connected = persistentConnected || browserConnected === true;
    state.googleCalendarConnected = connected;
    const base = persistentConnected
        ? "Google Calendar is connected through the persistent Apps Script integration."
        : browserConnected
            ? "Google Calendar browser authorization is connected."
            : "Google Calendar is not connected.";
    setStatus(els.googleCalendarStatus, [base, state.googleCalendarMessage].filter(Boolean).join(" "));
    updateSystemSyncStatusIndicator();
}

window.updateGoogleCalendarStatusMessage = (message) => {
    state.googleCalendarMessage = message || "";
    refreshGoogleCalendarStatus().catch(console.error);
};

window.refreshGoogleCalendarStatus = refreshGoogleCalendarStatus;

async function savePreplyCalendarId() {
    if (!state.teacherUser) {
        setStatus(els.googleCalendarStatus, "Sign in as a teacher first.", "error");
        return;
    }
    const raw = (els.teacherPreplyCalendarId?.value || "").trim();
    const normalized = window.normalizeCalendarId ? window.normalizeCalendarId(raw) : raw;
    await window.db.collection("teachers").doc(state.teacherUser.uid).set({
        preplyCalendarId: normalized,
        googleCalendar: {
            preplyCalendarId: normalized,
            updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
        },
    }, { merge: true });
    window.preplyCalendarId = normalized;
    state.googleCalendarMessage = normalized ? "Preply calendar ID saved." : "Preply calendar ID cleared.";
    await refreshGoogleCalendarStatus();
}

function wireTeacherActions() {
    els.teacherForgotPasswordBtn?.addEventListener("click", async (event) => {
        try {
            await sendPasswordResetLink({
                emailInput: els.teacherEmail,
                statusElement: els.teacherLoginMsg,
                button: event.currentTarget,
            });
        } catch (error) {
            setStatus(els.teacherLoginMsg, error.message || "Could not send password reset email.", "error");
        }
    });

    els.teacherLoginForm?.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (!window.auth) {
            setStatus(els.teacherLoginMsg, "Firebase is not configured.", "error");
            return;
        }
        try {
            setAppLoading(true, "Signing in...");
            setButtonLoading(els.teacherLoginSubmit, true, "Signing in...");
            setStatus(els.teacherLoginMsg, "Signing in...");
            await window.auth.signInWithEmailAndPassword(
                (els.teacherEmail?.value || "").trim(),
                els.teacherPassword?.value || ""
            );
        } catch (error) {
            setStatus(els.teacherLoginMsg, error.message || "Sign-in failed.", "error");
        } finally {
            setAppLoading(false);
            setButtonLoading(els.teacherLoginSubmit, false);
        }
    });

    els.teacherLogoutBtn?.addEventListener("click", async () => {
        if (!window.auth) return;
        await withButtonLoading(els.teacherLogoutBtn, "Signing out...", () => window.auth.signOut());
    });

}

function getTeacherActionsContext() {
    return {
        CALENDAR_SYNC_STATES,
        DAY_KEYS,
        approveStudentPackage,
        cancelBooking,
        clearAllBookings,
        clearTeacherCalendarDropPreview,
        closeStudentLessonsModal,
        commitTeacherCalendarMove,
        createInitialProfileSettings,
        deleteCalendarEventForBooking,
        deleteCanceledBooking,
        deleteReviewFromCloud,
        deleteStudentProfile,
        els,
        ensureGoogleCalendarModuleLoaded,
        escapeHtml,
        formatMoney,
        gatherPackagesFromUi,
        getActiveStudentCount,
        getConfiguredLessonPrice,
        getCustomTeacherSlotMs,
        getDefaultBookingSettings,
        getLocalTimezone,
        getTeacherCalendarDropDetails,
        getTeacherTimezone,
        getTeacherTimezoneMode,
        isAlreadyDeletedCalendarEvent,
        isValidTimezone,
        markBookingCompleted,
        markStudentTrialUsed,
        normalizeMeetingUrl,
        openClassroomDirectly,
        openRescheduleModal,
        openStudentLessonsModal,
        openTeacherCalendarCreateModal,
        reconcileStudentBalances,
        refreshAppsScriptEmailQuota,
        refreshGoogleCalendarStatus,
        refreshRuntimeBusyBlocks,
        refreshTeacherBookings,
        refreshTeacherStudents,
        removeImportedCalendarExceptions,
        renderBookingCalendar,
        renderExceptions,
        renderProfileUi,
        renderReviewsUi,
        renderTeacherPackagesUi,
        renderTeacherWeekCalendar,
        rescheduleTeacherBooking,
        resetStudentFreeTrial,
        resizeImageToDataUrl,
        resizeTeacherBooking,
        saveCloudProfileSettings,
        saveCourseOffers,
        saveLocalProfileSettings,
        saveLocalReviews,
        savePreplyCalendarId,
        saveStudentFinance,
        saveTeacherContactSettings,
        saveTeacherPackages,
        saveTeacherSettings,
        sendWhatsAppReminder,
        setAppLoading,
        setButtonLoading,
        setStatus,
        showAppConfirm,
        showAppToast,
        showTeacherBookingDetails,
        showTeacherCalendarDropPreview,
        startPreplyStatisticsAutoSync,
        state,
        switchTeacherTab,
        syncPreplyStatistics,
        syncPublicReviewSummary,
        syncTeacherFormFields,
        syncTeacherTimezoneUi,
        toMoneyValue,
        updateAvatarPreview,
        updateEmailQuotaUi,
        updateStudentOfferUi,
        updateTeacherOverviewStats,
        validPrice,
        withButtonLoading,
    };
}

function showScreen(screenId) {
    if (screenId === "teacher-screen" && (!state.teacherUser || state.teacherRole !== "teacher")) {
        els.teacherLoginModal?.classList.add("modal--open");
        return;
    }
    document.querySelectorAll(".app-screen").forEach((screen) => {
        screen.classList.toggle("app-screen--active", screen.id === screenId);
    });
    document.querySelectorAll(".nav-link").forEach((button) => {
        button.classList.toggle("is-active", button.getAttribute("data-target") === screenId);
    });
    if (screenId === "student-screen") {
        withAppLoading("Loading available times...", () => ensureBookingCalendarLoaded()).catch(console.error);
        startGoogleBusyAutoRefresh();
        stopTeacherCalendarAutoRefresh();
    } else if (screenId === "teacher-screen") {
        stopGoogleBusyAutoRefresh();
        startTeacherCalendarAutoRefresh();
    } else {
        stopGoogleBusyAutoRefresh();
        stopTeacherCalendarAutoRefresh();
    }
}

async function handleAuthState(user) {
    stopStudentProfileListener();
    stopStudentBookingsListener();
    stopBalanceReconcileAutoRefresh();
    stopTeacherLessonFeedbackListener();
    stopPreplyStatisticsAutoSync();
    stopTeacherCalendarAutoRefresh();
    state.currentUser = user || null;
    state.currentRole = "";
    state.studentProfile = null;
    state.teacherUser = null;
    state.teacherRole = "";
    state.googleCalendarConnected = false;
    state.publicSettingsLoaded = false;
    state.bookingCalendarLoaded = false;
    state.publicSettingsInFlight = null;
    state.bookingCalendarInFlight = null;
    state.busyBlocksRangeDays = 0;
    state.teacherLessonFeedbackLoaded = false;

    if (!user) {
        studentBookingsUiMod?.clearUpcomingBannerInterval();
        teacherCalendarMod?.clearTeacherUpcomingBanner();
        const bannerEl = document.getElementById("upcomingLessonBanner");
        if (bannerEl) {
            bannerEl.style.display = "none";
            bannerEl.innerHTML = "";
        }
        const teacherBannerEl = document.getElementById("teacherUpcomingLessonBanner");
        if (teacherBannerEl) {
            teacherBannerEl.style.display = "none";
            teacherBannerEl.innerHTML = "";
        }
        if (els.teacherDashboard) els.teacherDashboard.hidden = true;
        if (els.teacherAuthBadge) els.teacherAuthBadge.textContent = "Signed out";
        setStatus(els.teacherAuthMsg, "Sign in to access teacher controls.");
        setStatus(els.teacherLoginMsg, "");
        updateStudentAuthUi();
        showScreen("welcome-screen");
        return;
    }

    const resolved = await resolveUserRole({
        db: window.db,
        uid: user.uid,
        email: user.email,
        savedRole: "",
        fallbackRole: "",
    });
    state.currentRole = resolved.role || "student";
    state.studentProfile = resolved.data || {};

    if (state.currentRole !== "teacher") {
        if (els.teacherDashboard) els.teacherDashboard.hidden = true;
        if (els.teacherAuthBadge) els.teacherAuthBadge.textContent = "Signed out";
        setStatus(els.teacherAuthMsg, "Sign in to access teacher controls.");
        setStatus(els.teacherLoginMsg, "");
        updateStudentAuthUi();
        syncStudentReviewUi();
        showScreen("student-screen");
        startStudentProfileListener();
        startStudentBookingsListener();
        await Promise.all([
            loadStudentBookings(),
            ensureBookingCalendarLoaded(),
        ]);
        return;
    }

    state.teacherUser = user;
    state.teacherRole = "teacher";
    await ensureTeacherUiInitialized();
    studentBookingsUiMod?.clearUpcomingBannerInterval();
    const bannerEl = document.getElementById("upcomingLessonBanner");
    if (bannerEl) {
        bannerEl.style.display = "none";
        bannerEl.innerHTML = "";
    }
    updateStudentAuthUi();

    bootstrapTeacherAccess({
        db: window.db,
        firebase: window.firebase,
        uid: user.uid,
        email: user.email,
    }).catch((error) => console.warn("Could not refresh teacher access documents.", error));

    if (!els.teacherDashboard) {
        console.warn("Teacher dashboard markup is missing; skipping teacher UI render.");
        return;
    }
    els.teacherDashboard.hidden = false;
    switchTeacherTab(state.activeTeacherTab || "tab-home");
    if (els.teacherAuthBadge) els.teacherAuthBadge.textContent = user.email || "Teacher";
    setStatus(els.teacherAuthMsg, "Teacher access active.", "success");
    setStatus(els.teacherLoginMsg, "");
    els.teacherLoginModal?.classList.remove("modal--open");

    showScreen("teacher-screen");
    refreshGoogleCalendarStatus().catch((error) => {
        console.warn("Could not refresh Google Calendar connection status.", error);
    });
    if (els.teacherLessonFeedbackCount) {
        els.teacherLessonFeedbackCount.textContent = `${LESSON_FEEDBACK_BASELINE.studentCount} students · 0 new lesson ratings`;
    }
    renderLessonFeedbackMetricCards(els.teacherLessonFeedbackMetrics, {
        count: LESSON_FEEDBACK_BASELINE.studentCount,
        studentCount: LESSON_FEEDBACK_BASELINE.studentCount,
        lessonCount: 0,
        averages: LESSON_FEEDBACK_BASELINE.averages,
    });
    startTeacherLessonFeedbackListener();

    window.db.collection("teachers").doc(user.uid).get().then((teacherDoc) => {
        const teacherData = teacherDoc.exists ? (teacherDoc.data() || {}) : {};
        state.teacherCalendarStatistics = teacherData.calendarStatistics || {};
        renderPreplyStatisticsSummary(state.teacherCalendarStatistics);
        if (els.teacherAppsScriptUrl) els.teacherAppsScriptUrl.value = teacherData.appsScript?.webAppUrl || "";
        if (els.teacherPreplyCalendarId) {
            els.teacherPreplyCalendarId.value = teacherData.preplyCalendarId || teacherData.googleCalendar?.preplyCalendarId || "";
        }
        if (teacherData.calendarStatistics?.initialized === true) {
            const lastStatisticsSync = Number(teacherData.calendarStatistics?.lastSyncedAt || 0);
            if (Date.now() - lastStatisticsSync >= 24 * 60 * 60 * 1000) {
                syncPreplyStatistics()
                    .then(() => syncPlatformStatistics())
                    .catch((error) => {
                    console.warn("Initial completed-lesson statistics refresh failed.", error);
                });
            }
            startPreplyStatisticsAutoSync();
        }
    }).catch((error) => console.warn("Could not load teacher integration settings.", error));

    refreshTeacherDashboard().then(() => {
        startBalanceReconcileAutoRefresh();
    }).catch((error) => {
        console.error("Could not refresh teacher dashboard.", error);
        setStatus(els.teacherAuthMsg, "Teacher access active; some dashboard data could not refresh.", "error");
    });
    refreshAppsScriptEmailQuota().catch(console.error);
}

function buildTeacherScheduleUi() {
    renderTeacherDays();
}

let teacherUiInitialized = false;
let teacherDashboardActionsPromise = null;
let teacherStylesLoaded = false;
let teacherCalendarMod = null;
let teacherAnalyticsCtrl = null;
let studentActionsMod = null;
let studentBookingsUiMod = null;

async function openTeacherAnalyticsTab() {
    if (!teacherAnalyticsCtrl) {
        const mod = await import("./modules/teacher/teacherAnalytics.js?v=20261225-analytics");
        teacherAnalyticsCtrl = mod.createTeacherAnalyticsController();
    }
    return teacherAnalyticsCtrl.open();
}

function getSharedModuleContext() {
    return {
        CALENDAR_SYNC_STATES,
        LESSON_FEEDBACK_METRICS,
        MIN_BOOKING_LEAD_MINUTES,
        STUDENT_CHANGE_CUTOFF_MS,
        addDaysToDateKey,
        addReviewToCloud,
        bookingDeps,
        buildPayPalPackageUrl,
        buildWhatsAppUrl,
        cancelStudentBooking,
        clearTeacherCalendarSelectionPreview,
        clearWhiteboard,
        closeClassroomModal,
        closeRescheduleModal,
        commitBookingWithReservation,
        commitTeacherBookingWithClaims,
        confirmStudentCancellation,
        createCalendarEventForBooking,
        getCurrentClassroomBooking: () => currentClassroomBooking,
        dedupeCalendarMirrors,
        els,
        ensureAllReviewsLoaded,
        ensureBookingCalendarLoaded,
        escapeHtml,
        findBookingConflict,
        findTeacherLessonConflict,
        formatDateKey,
        formatMoney,
        formatSlotTime,
        formatTimezoneGmt,
        formatWeekRangeLabel,
        getActiveStudentCount,
        getAvailableSlots,
        getClassroomMeetingUrl,
        getConfiguredLessonPrice,
        getDateKey,
        getDisplayTimezone,
        getLessonAccessState,
        getLessonEndMs,
        getLessonEntryLabel,
        getLocalTimezone,
        getModalCustomSlotMs,
        getSchedulableSlots,
        getScheduleStartDateKey,
        getSlotClaimId,
        getStudentName,
        getStudentPhone,
        getStudentTotalLessonCredits,
        getTeacherCalendarDropDetails,
        getTeacherSchedulingStudents,
        getTeacherTimezone,
        getUpcomingRelativeTime,
        getWeeklyRecurringSlot,
        getZonedParts,
        hideLessonFeedbackCard,
        initWhiteboard,
        isLessonHistorical,
        isLocalDevHost,
        isStudentSignedIn,
        isUnchargedPaidBooking,
        loadBookingStatus,
        loadStudentBookings,
        loadTeacherSchedulingStudents,
        moveVisibleBookingDay,
        normalizePayPalLink,
        normalizePhoneNumber,
        openClassroomDirectly,
        openLessonFeedbackCard,
        openRescheduleModal,
        parseProfileCounter,
        refreshRuntimeBusyBlocks,
        refreshTeacherBookings,
        refreshTeacherDashboard,
        renderBookingCalendar,
        renderLessonFeedbackStars,
        renderPreplyStatisticsSummary,
        renderProfileUi,
        renderRescheduleModalSlots,
        renderReviewsUi,
        requestFullCourseAccess,
        rescheduleStudentBooking,
        rescheduleTeacherBooking,
        saveCloudProfileSettings,
        saveLocalProfileSettings,
        saveLocalReviews,
        saveWhiteboardToCloud,
        sendPasswordResetLink,
        sendWhatsAppReminder,
        setAppLoading,
        setButtonLoading,
        setRescheduleSelectedSlot,
        setSelectedSlot,
        setStatus,
        setStudentAuthMode,
        showAppPrompt,
        showAppToast,
        showBookingCalendarLoading,
        showScreen,
        showTeacherCalendarSelectionPreview,
        startStudentProfileListener,
        state,
        stopStudentProfileListener,
        submitGuestBooking,
        syncBookingGridSelection,
        syncLessonFeedbackPrompt,
        syncPublicStudentCounts,
        syncStudentReviewUi,
        updateBookingDayControls,
        updateBookingSubmitState,
        updateCourseAccessRequestUi,
        updateTeacherOverviewStats,
        validPrice,
        setWhiteboardColor,
        setWhiteboardTool,
        withAppLoading,
        withButtonLoading,
        zonedDateTimeToUtcMs,
    };
}

function ensureStudentModulesInitialized() {
    if (!studentBookingsUiMod) studentBookingsUiMod = createStudentBookingsUiModule(getSharedModuleContext());
    if (!studentActionsMod) studentActionsMod = createStudentActionsModule(getSharedModuleContext());
}

function ensureTeacherStylesLoaded() {
    if (teacherStylesLoaded || typeof document === "undefined") return;
    teacherStylesLoaded = true;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = "css/teacher.css?v=20261225-split";
    document.head.appendChild(link);
}

function ensureTeacherUiInitialized() {
    ensureTeacherStylesLoaded();
    if (teacherUiInitialized) return teacherDashboardActionsPromise || Promise.resolve();
    teacherUiInitialized = true;
    initializeTeacherTimezoneSelectors();
    buildTeacherScheduleUi();
    teacherDashboardActionsPromise = Promise.all([
        import("./modules/teacher/teacherCalendar.js?v=20261225-split"),
        import("./modules/teacher/teacherDashboardActions.js?v=20261225-split"),
    ])
        .then(([calMod, actionsMod]) => {
            teacherCalendarMod = calMod.createTeacherCalendarModule(getSharedModuleContext());
            actionsMod.wireTeacherDashboardActions(getTeacherActionsContext());
        })
        .catch((error) => {
            console.error("Could not load teacher dashboard modules.", error);
            teacherUiInitialized = false;
            teacherDashboardActionsPromise = null;
        });
    return teacherDashboardActionsPromise;
}

async function init() {
    cacheDom();
    ensureStudentModulesInitialized();
    syncResponsiveWelcomeLayout();
    window.addEventListener("resize", syncResponsiveWelcomeLayout);
    initializeStudentTimezoneSelector();
    renderProfileUi();
    renderReviewsUi();
    updateStudentOfferUi();
    loadPublicLessonFeedbackSummary().catch(console.error);
    syncStudentReviewUi();
    setStudentAuthMode("login");
    updateStudentAuthUi();
    wireStudentActions();
    wireTeacherActions();
    showScreen("welcome-screen");

    if (!window.db || !window.auth) {
        setStatus(els.bookingMsg, "Firebase config is missing. Check js/config.js.", "error");
        return;
    }

    initVisitorAnalytics({ isTeacherSession: () => state.teacherRole === "teacher" });

    startPublicProfileListener();
    loadPublicSettings({ force: true }).catch((error) => {
        console.warn("Could not load public lesson packages.", error);
        updateStudentOfferUi();
    });

    if (new URLSearchParams(window.location.search).get("teacher") === "1") {
        els.teacherLoginModal?.classList.add("modal--open");
    }

    loadCloudProfileSettings(window.db, createInitialProfileSettings()).then((cloudProf) => {
        if (cloudProf) {
            // Refresh an empty or obsolete generic profile bio without importing another teacher's identity.
            if (!cloudProf.bioText ||
                cloudProf.bioText.includes("Modern Standard Arabic (MSA)") ||
                cloudProf.bioText.includes("I’m a Palestinian Arabic tutor specializing")) {
                const updatedDefault = createInitialProfileSettings();
                cloudProf = {
                    ...cloudProf,
                    bioText: updatedDefault.bioText,
                    quoteArabic: updatedDefault.quoteArabic,
                    headline: updatedDefault.headline
                };
                saveCloudProfileSettings(window.db, cloudProf).catch(console.error);
            }
            state.profileSettings = cloudProf;
            saveLocalProfileSettings("teacher_profile_v1", cloudProf);
            renderProfileUi();
        }
    }).catch(console.error);

    loadCloudReviews(window.db, undefined, { limit: 6 }).then(async (cloudRevs) => {
        const initialRevs = createInitialReviews();

        // Clean and validate reviews
        const cleanedInitialRevs = initialRevs.map(r => {
            return {
                id: r.id,
                name: (r.name || "Student").trim(),
                country: (r.country || "🌐 Student").trim(),
                date: (r.date || "Recent").trim(),
                rating: Number(r.rating || 5),
                text: (r.text || "").trim(),
                tag: (r.tag || "Arabic Lesson").trim(),
                avatar: (r.avatar || (r.name ? r.name.substring(0, 2).toUpperCase() : "ST")).trim(),
                source: r.source || "",
                createdAt: r.createdAt || Date.now()
            };
        });

        // Filter out old Preply reviews
        let filteredRevs = (cloudRevs && cloudRevs.length ? cloudRevs : cleanedInitialRevs)
            .filter(r => !["rev-preply-1", "rev-preply-2", "rev-preply-3"].includes(r.id));

        const cloudIds = new Set(filteredRevs.map(r => r.id));
        if (!cloudRevs || !cloudRevs.length) cleanedInitialRevs.forEach((r) => { if (!cloudIds.has(r.id)) filteredRevs.push(r); });

        filteredRevs.sort((a, b) => {
            const indexA = cleanedInitialRevs.findIndex(ir => ir.id === a.id);
            const indexB = cleanedInitialRevs.findIndex(ir => ir.id === b.id);
            if (indexA !== -1 && indexB !== -1) return indexA - indexB;
            if (indexA !== -1) return -1;
            if (indexB !== -1) return 1;
            return (b.createdAt || 0) - (a.createdAt || 0);
        });

        state.reviews = filteredRevs;
        state.reviewsLoadedAll = !cloudRevs || cloudRevs.length < 6;
        state.reviewsMayHaveMore = Array.isArray(cloudRevs) && cloudRevs.length === 6;
        saveLocalReviews("teacher_reviews_v1", filteredRevs);
        renderReviewsUi();
    }).catch(console.error);

    window.auth.onAuthStateChanged((user) => {
        withAppLoading("Loading account...", () => handleAuthState(user)).catch(console.error);
    });
}

init().catch(console.error);
