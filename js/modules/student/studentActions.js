export function createStudentActionsModule(ctx) {
    const {
        LESSON_FEEDBACK_METRICS,
        STUDENT_CHANGE_CUTOFF_MS,
        addReviewToCloud,
        bookingDeps,
        buildPayPalPackageUrl,
        buildWhatsAppUrl,
        cancelStudentBooking,
        clearWhiteboard,
        closeClassroomModal,
        closeRescheduleModal,
        commitBookingWithReservation,
        confirmStudentCancellation,
        getCurrentClassroomBooking,
        els,
        ensureAllReviewsLoaded,
        ensureBookingCalendarLoaded,
        escapeHtml,
        findBookingConflict,
        formatTimezoneGmt,
        getClassroomMeetingUrl,
        getLessonEndMs,
        getLocalTimezone,
        getModalCustomSlotMs,
        getStudentName,
        getStudentPhone,
        hideLessonFeedbackCard,
        initWhiteboard,
        isLocalDevHost,
        isStudentSignedIn,
        loadBookingStatus,
        loadStudentBookings,
        moveVisibleBookingDay,
        normalizePhoneNumber,
        openClassroomDirectly,
        openLessonFeedbackCard,
        openRescheduleModal,
        refreshRuntimeBusyBlocks,
        refreshTeacherBookings,
        refreshTeacherDashboard,
        renderBookingCalendar,
        renderLessonFeedbackStars,
        renderRescheduleModalSlots,
        renderReviewsUi,
        requestFullCourseAccess,
        rescheduleStudentBooking,
        rescheduleTeacherBooking,
        saveLocalReviews,
        saveWhiteboardToCloud,
        sendPasswordResetLink,
        sendWhatsAppReminder,
        setAppLoading,
        setButtonLoading,
        setRescheduleSelectedSlot,
        setStatus,
        setStudentAuthMode,
        showAppToast,
        showBookingCalendarLoading,
        showScreen,
        startStudentProfileListener,
        state,
        stopStudentProfileListener,
        submitGuestBooking,
        syncStudentReviewUi,
        updateBookingSubmitState,
        updateCourseAccessRequestUi,
        setWhiteboardColor,
        setWhiteboardTool,
        withAppLoading,
        withButtonLoading,
    } = ctx;

    function wireStudentActions() {
        document.querySelectorAll("[data-target]").forEach((button) => {
            button.addEventListener("click", () => showScreen(button.getAttribute("data-target")));
        });

        const closeStudentPayment = () => {
            if (els.studentPaymentCard) els.studentPaymentCard.hidden = true;
        };
        els.studentPaymentOpenBtn?.addEventListener("click", () => {
            if (!els.studentPaymentCard) return;
            state.selectedPackage = null;
            document.querySelectorAll("#paymentPackagesGrid .package-card, #packagesGrid .package-card").forEach(card => card.classList.remove("is-selected"));
            if (els.studentPaypalLink) els.studentPaypalLink.disabled = true;
            const selectionMsg = document.getElementById("paymentPackageSelectionMsg");
            if (selectionMsg) selectionMsg.textContent = "Choose a package to continue.";
            const packageStep = document.getElementById("studentPaymentPackageStep");
            const warningStep = document.getElementById("studentPaymentWarningStep");
            if (packageStep) packageStep.hidden = false;
            if (warningStep) warningStep.hidden = true;
            els.studentPaymentCard.hidden = false;
            window.setTimeout(() => els.studentPaymentCloseBtn?.focus(), 0);
        });
        els.studentPaymentCloseBtn?.addEventListener("click", closeStudentPayment);
        els.studentPaymentCard?.addEventListener("click", (event) => {
            if (event.target === els.studentPaymentCard) closeStudentPayment();
        });

        renderLessonFeedbackStars();
        els.lessonFeedbackCard?.addEventListener("click", (event) => {
            const ratingButton = event.target.closest("[data-feedback-rating][data-feedback-metric]");
            if (!ratingButton) return;
            const metric = ratingButton.dataset.feedbackMetric;
            const value = Number(ratingButton.dataset.feedbackRating);
            if (!LESSON_FEEDBACK_METRICS.some(([key]) => key === metric) || value < 1 || value > 5) return;
            state.lessonFeedbackRatings[metric] = value;
            renderLessonFeedbackStars();
        });

        els.lessonFeedbackLater?.addEventListener("click", () => {
            state.lessonFeedbackDismissedBookingId = els.lessonFeedbackBookingId?.value || "";
            hideLessonFeedbackCard();
        });
        els.lessonFeedbackClose?.addEventListener("click", () => {
            state.lessonFeedbackDismissedBookingId = els.lessonFeedbackBookingId?.value || "";
            hideLessonFeedbackCard();
        });
        els.lessonFeedbackReminder?.addEventListener("click", () => {
            state.lessonFeedbackDismissedBookingId = "";
            openLessonFeedbackCard();
        });

        els.lessonFeedbackForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const bookingId = els.lessonFeedbackBookingId?.value || "";
            if (!bookingId || !state.currentUser || state.currentRole !== "student") return;
            setStatus(els.lessonFeedbackMsg, "");
            try {
                await withButtonLoading(els.lessonFeedbackSubmit, "Submitting...", async () => {
                    const bookingSnap = await window.db.collection("bookings").doc(bookingId).get();
                    if (!bookingSnap.exists) throw new Error("Lesson booking was not found.");
                    const booking = bookingSnap.data() || {};
                    if (booking.studentUid !== state.currentUser.uid) throw new Error("This lesson does not belong to your account.");
                    if (getLessonEndMs(booking) > Date.now()) throw new Error("Feedback opens after the lesson ends.");
                    const ratings = { ...state.lessonFeedbackRatings };
                    if (LESSON_FEEDBACK_METRICS.some(([key]) => Number(ratings[key] || 0) < 1)) {
                        throw new Error("Please choose a star rating for every item.");
                    }
                    const overall = LESSON_FEEDBACK_METRICS.reduce((sum, [key]) => sum + Number(ratings[key]), 0) / LESSON_FEEDBACK_METRICS.length;
                    await window.db.collection("lessonFeedback").doc(bookingId).set({
                        bookingId,
                        studentUid: state.currentUser.uid,
                        lessonSlot: Number(booking.slot || 0),
                        lessonDurationMinutes: Number(booking.durationMinutes || 50),
                        ratings,
                        overall,
                        comment: String(els.lessonFeedbackComment?.value || "").trim(),
                        createdAt: Date.now(),
                    });
                });
                setStatus(els.lessonFeedbackMsg, "Thank you. Your lesson feedback was saved privately.", "success");
                window.setTimeout(() => {
                    state.pendingLessonFeedbackBooking = null;
                    if (els.lessonFeedbackReminder) els.lessonFeedbackReminder.hidden = true;
                    hideLessonFeedbackCard();
                    if (els.lessonFeedbackComment) els.lessonFeedbackComment.value = "";
                }, 1200);
            } catch (error) {
                setStatus(els.lessonFeedbackMsg, error.message || "Could not save lesson feedback.", "error");
            }
        });

        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && state.currentRole === "student") {
                loadStudentBookings().catch(console.error);
            }
        });

        els.openStudentGateBtn?.addEventListener("click", (event) => {
            if (isStudentSignedIn()) {
                withButtonLoading(event.currentTarget, "Loading...", async () => {
                    showScreen("student-screen");
                    await ensureBookingCalendarLoaded();
                }).catch(console.error);
                return;
            }
            els.studentAuthModal?.classList.add("modal--open");
            setStatus(els.studentAuthMsg, "");
        });

        els.bookFreeTrialBtn?.addEventListener("click", (event) => {
            if (isStudentSignedIn()) {
                withButtonLoading(event.currentTarget, "Loading schedule...", async () => {
                    showScreen("student-screen");
                    await ensureBookingCalendarLoaded();
                }).catch(console.error);
                return;
            }
            setStudentAuthMode("signup");
            els.studentAuthModal?.classList.add("modal--open");
            setStatus(els.studentAuthMsg, "Create an account or sign in to book your Free Trial Lesson!", "success");
        });

        els.welcomeWhatsappBtn?.addEventListener("click", () => {
            const message = "Hello Jaffer! I would like to inquire about booking a free trial lesson.";
            const url = buildWhatsAppUrl(state.contactSettings, message);
            if (!url) {
                showAppToast("WhatsApp contact is not configured yet.", "warning");
                return;
            }
            window.open(url, "_blank", "noopener,noreferrer");
        });

        els.openTeacherGateBtn?.addEventListener("click", (event) => {
            if (state.teacherUser && state.teacherRole === "teacher") {
                showScreen("teacher-screen");
                refreshTeacherDashboard().catch((error) => {
                    console.error("Could not refresh teacher dashboard.", error);
                    setStatus(els.teacherAuthMsg, "The dashboard opened, but some data could not refresh.", "error");
                });
                return;
            }
            els.teacherLoginModal?.classList.add("modal--open");
            setStatus(els.teacherLoginMsg, "");
        });

        els.studentLoginModeBtn?.addEventListener("click", () => setStudentAuthMode("login"));
        els.studentSignupModeBtn?.addEventListener("click", () => setStudentAuthMode("signup"));

        els.studentForgotPasswordBtn?.addEventListener("click", async (event) => {
            try {
                await sendPasswordResetLink({
                    emailInput: els.studentEmail,
                    statusElement: els.studentAuthMsg,
                    button: event.currentTarget,
                });
            } catch (error) {
                setStatus(els.studentAuthMsg, error.message || "Could not send password reset email.", "error");
            }
        });

        els.studentAuthForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!window.auth) {
                setStatus(els.studentAuthMsg, "Firebase is not configured.", "error");
                return;
            }
            const email = (els.studentEmail?.value || "").trim().toLowerCase();
            const password = els.studentPassword?.value || "";
            const name = (els.studentName?.value || "").trim().slice(0, 100);
            const phone = normalizePhoneNumber();
            try {
                setAppLoading(true, state.studentAuthMode === "signup" ? "Creating account..." : "Signing in...");
                setButtonLoading(
                    els.studentAuthSubmit,
                    true,
                    state.studentAuthMode === "signup" ? "Creating..." : "Signing in..."
                );
                setStatus(els.studentAuthMsg, state.studentAuthMode === "signup" ? "Creating account..." : "Signing in...");
                if (state.studentAuthMode === "signup") {
                    if (name.length < 2) {
                        setStatus(els.studentAuthMsg, "Please enter your full name.", "error");
                        setButtonLoading(els.studentAuthSubmit, false);
                        return;
                    }
                    if (!phone) {
                        setStatus(els.studentAuthMsg, "Please enter your mobile number.", "error");
                        setButtonLoading(els.studentAuthSubmit, false);
                        return;
                    }
                    let cred;
                    let newlyCreatedUser = null;
                    try {
                        cred = await window.auth.createUserWithEmailAndPassword(email, password);
                        newlyCreatedUser = cred.user;
                    } catch (createError) {
                        if (createError?.code !== "auth/email-already-in-use") throw createError;
                        // Recover an Auth account left behind by an earlier failed
                        // Firestore profile write. A complete account must use Sign In.
                        cred = await window.auth.signInWithEmailAndPassword(email, password);
                        const existingProfile = await window.db.collection("users").doc(cred.user.uid).get();
                        if (existingProfile.exists) {
                            await window.auth.signOut();
                            throw new Error("This account already exists. Choose Sign In instead.");
                        }
                    }
                    try {
                        await cred.user.updateProfile({ displayName: name });
                        await window.db.collection("users").doc(cred.user.uid).set({
                        email,
                        name,
                        phone,
                        role: "student",
                        createdAt: window.firebase.firestore.FieldValue.serverTimestamp(),
                        updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
                        createdBy: "student-signup",
                        });
                    } catch (profileError) {
                        if (newlyCreatedUser) {
                            await newlyCreatedUser.delete().catch(() => {});
                        }
                        throw new Error(profileError?.code === "permission-denied"
                            ? "Account setup was blocked by Firebase permissions. Please try again after the teacher updates the site."
                            : (profileError?.message || "Could not finish creating the student profile."));
                    }
                    // The account is already complete at this point. Email delivery
                    // is best-effort and must never roll back or block sign-up.
                    newlyCreatedUser = null;
                    state.signupNotificationAttemptedUid = cred.user.uid;
                    await Promise.race([
                        new Promise((resolve) => window.setTimeout(resolve, 4000)),
                        window.notifyNewStudentSignupViaAppsScript?.({ studentId: cred.user.uid, name, email, phone })
                    ])
                        .then((result) => {
                            if (result && result.success === false) console.warn("Teacher signup notification was not sent:", result.message);
                        })
                        .catch((error) => console.warn("Teacher signup notification failed:", error));
                    setStatus(els.studentAuthMsg, "Account created. You can book now.", "success");
                    els.studentAuthModal?.classList.remove("modal--open");
                    showScreen("student-screen");
                } else {
                    await window.auth.signInWithEmailAndPassword(email, password);
                    setStatus(els.studentAuthMsg, "Signed in.", "success");
                    els.studentAuthModal?.classList.remove("modal--open");
                    showScreen("student-screen");
                }
            } catch (error) {
                setStatus(els.studentAuthMsg, error.message || "Student sign-in failed.", "error");
            } finally {
                setAppLoading(false);
                setButtonLoading(els.studentAuthSubmit, false);
            }
        });

        els.studentLogoutBtn?.addEventListener("click", async () => {
            if (!window.auth) return;
            await withButtonLoading(els.studentLogoutBtn, "Signing out...", () => window.auth.signOut());
        });

        els.studentDeleteAccountBtn?.addEventListener("click", () => {
            if (!isStudentSignedIn()) return;
            if (els.studentDeleteAccountPassword) els.studentDeleteAccountPassword.value = "";
            setStatus(els.studentDeleteAccountMsg, "");
            els.studentDeleteAccountModal?.classList.add("modal--open");
            window.setTimeout(() => els.studentDeleteAccountPassword?.focus(), 0);
        });

        els.studentDeleteAccountForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const user = window.auth?.currentUser;
            const password = els.studentDeleteAccountPassword?.value || "";
            if (!user || state.currentRole !== "student") {
                setStatus(els.studentDeleteAccountMsg, "Please sign in again before deleting your account.", "error");
                return;
            }
            if (!user.email || !password) {
                setStatus(els.studentDeleteAccountMsg, "Enter your password to continue.", "error");
                return;
            }

            const profileBackup = {
                ...(state.studentProfile || {}),
                email: state.studentProfile?.email || user.email,
                role: "student",
            };
            let profileDeleted = false;
            try {
                setButtonLoading(els.studentDeleteAccountConfirmBtn, true, "Deleting...");
                setStatus(els.studentDeleteAccountMsg, "Verifying your password...");
                const credential = window.firebase.auth.EmailAuthProvider.credential(user.email, password);
                await user.reauthenticateWithCredential(credential);

                stopStudentProfileListener();
                await window.db.collection("users").doc(user.uid).delete();
                profileDeleted = true;
                await user.delete();

                els.studentDeleteAccountModal?.classList.remove("modal--open");
                if (els.studentDeleteAccountPassword) els.studentDeleteAccountPassword.value = "";
                showScreen("welcome-screen");
            } catch (error) {
                if (profileDeleted && window.auth?.currentUser) {
                    try {
                        await window.db.collection("users").doc(user.uid).set(profileBackup, { merge: true });
                        startStudentProfileListener();
                    } catch (restoreError) {
                        console.error("Could not restore student profile after account deletion failed.", restoreError);
                    }
                }
                const message = error?.code === "auth/wrong-password" || error?.code === "auth/invalid-credential"
                    ? "The password is incorrect."
                    : (error?.message || "Could not delete your account. Please try again.");
                setStatus(els.studentDeleteAccountMsg, message, "error");
            } finally {
                setButtonLoading(els.studentDeleteAccountConfirmBtn, false);
            }
        });

        els.requestCourseAccessBtn?.addEventListener("click", async () => {
            await withButtonLoading(els.requestCourseAccessBtn, "Sending...", requestFullCourseAccess).catch((error) => {
                setStatus(els.courseAccessRequestMsg, error.message || "Could not send access request.", "error");
            });
        });

        els.bookingWeekPrev?.addEventListener("click", (event) => {
            withButtonLoading(event.currentTarget, "Loading...", async () => {
                state.bookingWeekOffset = Math.max(0, state.bookingWeekOffset - 1);
                state.visibleDateKey = "";
                showBookingCalendarLoading();
                await refreshRuntimeBusyBlocks();
                await renderBookingCalendar();
            }).catch(console.error);
        });

        els.bookingWeekNext?.addEventListener("click", (event) => {
            withButtonLoading(event.currentTarget, "Loading...", async () => {
                state.bookingWeekOffset += 1;
                state.visibleDateKey = "";
                showBookingCalendarLoading();
                await refreshRuntimeBusyBlocks();
                await renderBookingCalendar();
            }).catch(console.error);
        });

        els.studentTimezoneSelect?.addEventListener("change", async (event) => {
            const tz = event.target.value;
            state.studentTimezone = tz;

            if (els.selectedTimezoneName) els.selectedTimezoneName.textContent = tz;
            if (els.selectedTimezoneOffset) els.selectedTimezoneOffset.textContent = formatTimezoneGmt(tz);

            showBookingCalendarLoading();
            await renderBookingCalendar();
        });

        els.preplyReviewsSort?.addEventListener("change", (event) => {
            state.reviewsSortMode = event.target.value;
            state.reviewsExpanded = false;
            renderReviewsUi();
        });

        els.studentReviewsToggleBtn?.addEventListener("click", async () => {
            if (!state.reviewsExpanded && !state.reviewsLoadedAll) {
                els.studentReviewsToggleBtn.disabled = true;
                els.studentReviewsToggleBtn.textContent = "Loading reviews...";
                try {
                    await ensureAllReviewsLoaded();
                } finally {
                    els.studentReviewsToggleBtn.disabled = false;
                }
            }
            state.reviewsExpanded = !state.reviewsExpanded;
            renderReviewsUi();
            if (!state.reviewsExpanded) {
                els.studentReviewsSection?.scrollIntoView({ behavior: "smooth", block: "start" });
            }
        });

        els.viewFullScheduleBtn?.addEventListener("click", () => {
            state.showAllSlots = !state.showAllSlots;
            if (els.viewFullScheduleBtn) {
                els.viewFullScheduleBtn.textContent = state.showAllSlots ? "View simple schedule" : "View full schedule";
            }
            renderBookingCalendar().catch(console.error);
        });

        els.bookingDayPrev?.addEventListener("click", (event) => {
            withButtonLoading(event.currentTarget, "Loading...", () => moveVisibleBookingDay(-1)).catch(console.error);
        });

        els.bookingDayNext?.addEventListener("click", (event) => {
            withButtonLoading(event.currentTarget, "Loading...", () => moveVisibleBookingDay(1)).catch(console.error);
        });

        els.bookingStatusBtn?.addEventListener("click", (event) => {
            if (!state.currentUser) {
                setStatus(els.bookingStatusMsg, "Sign in to see your bookings.", "error");
                return;
            }
            setStatus(els.bookingStatusMsg, "");
            withButtonLoading(event.currentTarget, "Refreshing...", () => loadStudentBookings()).catch(() => {
                setStatus(els.bookingStatusMsg, "Unable to load booking status right now.", "error");
            });
        });

        els.bookingStatusList?.addEventListener("click", async (event) => {
            const button = event.target.closest("[data-student-action]");
            if (!button) return;
            const item = button.closest("[data-student-booking-id]");
            const bookingId = item?.dataset.studentBookingId || "";
            const action = button.dataset.studentAction;
            if (!bookingId) return;
            const loadingTextByAction = {
                cancel: "Canceling...",
                reschedule: "Loading times...",
                "confirm-reschedule": "Rescheduling...",
            };
            const shouldShowLoading = Boolean(loadingTextByAction[action]) && action !== "cancel";
            try {
                if (shouldShowLoading) {
                    setAppLoading(true, loadingTextByAction[action]);
                    setButtonLoading(button, true, loadingTextByAction[action]);
                }
                setStatus(els.bookingStatusMsg, "");
                if (action === "close-reschedule") {
                    const panel = item.querySelector(".booking-item__resched");
                    panel?.classList.remove("is-open");
                    if (panel) panel.innerHTML = "";
                    return;
                }
                if (action === "classroom") {
                    if (bookingId.startsWith("demo-")) {
                        openClassroomDirectly({ id: bookingId, name: state.currentUser?.displayName || "Student" });
                        return;
                    }
                    const lessonTab = window.open("about:blank", "_blank");
                    if (!lessonTab) {
                        showAppToast("Your browser blocked the lesson tab. Allow pop-ups for this site, then click Join Lesson again.", "warning");
                        return;
                    }
                    lessonTab.opener = null;
                    try {
                        const bookingSnap = await window.db.collection("bookings").doc(bookingId).get();
                        const booking = { id: bookingSnap.id, ...(bookingSnap.data() || {}) };
                        await openClassroomDirectly(booking, lessonTab);
                    } catch (error) {
                        lessonTab.close();
                        throw error;
                    }
                    return;
                }
                if (action === "whatsapp-reminder") {
                    const bookingSnap = await window.db.collection("bookings").doc(bookingId).get();
                    const booking = { id: bookingSnap.id, ...(bookingSnap.data() || {}) };
                    sendWhatsAppReminder(booking);
                    return;
                }
                if (action === "cancel") {
                    const bookingSnap = await window.db.collection("bookings").doc(bookingId).get();
                    const booking = { id: bookingSnap.id, ...(bookingSnap.data() || {}) };
                    if (!await confirmStudentCancellation(booking)) return;
                    const result = await cancelStudentBooking(bookingId);
                    setStatus(
                        els.bookingStatusMsg,
                        result.calendarDeletePending
                            ? "Booking canceled. Calendar removal will be retried."
                            : "Booking canceled.",
                        "success"
                    );
                    await loadStudentBookings();
                    await renderBookingCalendar();
                    return;
                }
                if (action === "reschedule") {
                    const bookingSnap = await window.db.collection("bookings").doc(bookingId).get();
                    const booking = { id: bookingSnap.id, ...(bookingSnap.data() || {}) };
                    if (booking.studentUid !== state.currentUser?.uid) throw new Error("This booking does not belong to your account.");
                    if (Number(booking.slot || 0) - Date.now() < STUDENT_CHANGE_CUTOFF_MS) {
                        throw new Error("You cannot reschedule less than 12 hours before the lesson.");
                    }
                    await openRescheduleModal({ role: "student", bookingId, booking, allowCustom: false });
                    return;
                }
                if (action === "confirm-reschedule") {
                    const newSlot = Number(item.querySelector(".booking-resched-select")?.value || 0);
                    if (!newSlot) return;
                    await refreshRuntimeBusyBlocks();
                    if (!state.busySyncReady) {
                        setStatus(els.bookingStatusMsg, "Calendar sync is unavailable. Please try again later.", "error");
                        return;
                    }
                    await rescheduleStudentBooking(bookingId, newSlot);
                    setStatus(els.bookingStatusMsg, "Booking rescheduled.", "success");
                    await loadStudentBookings();
                    await renderBookingCalendar();
                }
            } catch (error) {
                setStatus(els.bookingStatusMsg, error.message || "Could not update booking.", "error");
            } finally {
                if (shouldShowLoading) {
                    setAppLoading(false);
                    setButtonLoading(button, false);
                }
            }
        });

        document.querySelectorAll("[data-close-reschedule-modal]").forEach((button) => {
            button.addEventListener("click", () => closeRescheduleModal());
        });

        els.rescheduleWeekPrev?.addEventListener("click", (event) => {
            withButtonLoading(event.currentTarget, "Loading...", async () => {
                state.rescheduleModal.weekOffset = Math.max(0, Number(state.rescheduleModal.weekOffset || 0) - 1);
                await renderRescheduleModalSlots();
            }).catch((error) => {
                setStatus(els.rescheduleMsg, error.message || "Could not load available times.", "error");
            });
        });

        els.rescheduleWeekNext?.addEventListener("click", (event) => {
            withButtonLoading(event.currentTarget, "Loading...", async () => {
                state.rescheduleModal.weekOffset = Number(state.rescheduleModal.weekOffset || 0) + 1;
                await renderRescheduleModalSlots();
            }).catch((error) => {
                setStatus(els.rescheduleMsg, error.message || "Could not load available times.", "error");
            });
        });

        els.rescheduleGrid?.addEventListener("click", (event) => {
            const button = event.target.closest("[data-reschedule-slot]");
            if (!button) return;
            setRescheduleSelectedSlot(Number(button.dataset.rescheduleSlot || 0));
            setStatus(els.rescheduleMsg, "");
        });

        [els.rescheduleCustomDate, els.rescheduleCustomTime].forEach((input) => {
            input?.addEventListener("input", () => {
                if (!state.rescheduleModal.allowCustom) return;
                state.rescheduleModal.selectedSlot = 0;
                document.querySelectorAll("[data-reschedule-slot]").forEach((button) => button.classList.remove("is-selected"));
                setStatus(els.rescheduleMsg, "");
            });
        });

        els.rescheduleConfirmBtn?.addEventListener("click", async (event) => {
            const modalState = state.rescheduleModal;
            if (!modalState.bookingId || !modalState.booking) return;
            const customSlot = modalState.allowCustom ? getModalCustomSlotMs() : 0;
            const newSlot = Number(modalState.selectedSlot || 0) || customSlot;
            if (!newSlot) {
                setStatus(els.rescheduleMsg, "Choose an available time first.", "error");
                return;
            }
            if (newSlot <= Date.now()) {
                setStatus(els.rescheduleMsg, "Choose a future time.", "error");
                return;
            }
            try {
                await withButtonLoading(event.currentTarget, "Rescheduling...", async () => {
                    if (modalState.role === "student") {
                        await rescheduleStudentBooking(modalState.bookingId, newSlot);
                        setStatus(els.bookingStatusMsg, "Booking rescheduled.", "success");
                        await loadStudentBookings();
                    } else {
                        await rescheduleTeacherBooking(modalState.bookingId, modalState.booking, newSlot);
                        setStatus(els.teacherBookingMsg, "Booking rescheduled.", "success");
                        await refreshTeacherBookings();
                    }
                    await renderBookingCalendar();
                    closeRescheduleModal();
                });
            } catch (error) {
                setStatus(els.rescheduleMsg, error.message || "Could not reschedule booking.", "error");
            }
        });

        els.contactWhatsAppBtn?.addEventListener("click", () => {
            const message = "Hello, I want help with booking a lesson.";
            const url = buildWhatsAppUrl(state.contactSettings, message);
            if (!url) {
                setStatus(els.bookingMsg, "WhatsApp contact is not configured yet.", "error");
                return;
            }
            window.open(url, "_blank", "noopener,noreferrer");
        });

        els.contactEmailBtn?.addEventListener("click", () => {
            const email = (state.contactSettings.email || "").trim();
            if (!email) {
                setStatus(els.bookingMsg, "Contact email is not configured yet.", "error");
                return;
            }
            window.location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent("Lesson booking inquiry")}`;
        });

        document.querySelectorAll("[data-close-booking-success]").forEach((button) => {
            button.addEventListener("click", () => {
                els.bookingSuccessModal?.classList.remove("modal--open");
            });
        });

        document.querySelectorAll("[data-close-teacher-modal]").forEach((button) => {
            button.addEventListener("click", () => {
                els.teacherLoginModal?.classList.remove("modal--open");
            });
        });

        document.querySelectorAll("[data-close-student-modal]").forEach((button) => {
            button.addEventListener("click", () => {
                els.studentAuthModal?.classList.remove("modal--open");
            });
        });

        document.querySelectorAll("[data-close-delete-account-modal]").forEach((button) => {
            button.addEventListener("click", () => {
                els.studentDeleteAccountModal?.classList.remove("modal--open");
                if (els.studentDeleteAccountPassword) els.studentDeleteAccountPassword.value = "";
                setStatus(els.studentDeleteAccountMsg, "");
            });
        });

        document.querySelectorAll("[data-close-classroom-modal]").forEach((button) => {
            button.addEventListener("click", () => closeClassroomModal());
        });

        const tabBoardBtn = document.getElementById("classroomTabBoardBtn");
        const tabNotesBtn = document.getElementById("classroomTabNotesBtn");
        const tabMaterialsBtn = document.getElementById("classroomTabMaterialsBtn");

        const boardTab = document.getElementById("classroomBoardTab");
        const notesTab = document.getElementById("classroomNotesTab");
        const materialsTab = document.getElementById("classroomMaterialsTab");

        tabBoardBtn?.addEventListener("click", () => {
            if (boardTab) boardTab.style.display = "flex";
            if (notesTab) notesTab.style.display = "none";
            if (materialsTab) materialsTab.style.display = "none";
            tabBoardBtn.className = "btn btn--small btn--primary";
            if (tabNotesBtn) tabNotesBtn.className = "btn btn--small btn--ghost";
            if (tabMaterialsBtn) tabMaterialsBtn.className = "btn btn--small btn--ghost";
            setTimeout(() => initWhiteboard(), 100);
        });

        tabNotesBtn?.addEventListener("click", () => {
            if (boardTab) boardTab.style.display = "none";
            if (notesTab) notesTab.style.display = "flex";
            if (materialsTab) materialsTab.style.display = "none";
            tabNotesBtn.className = "btn btn--small btn--primary";
            if (tabBoardBtn) tabBoardBtn.className = "btn btn--small btn--ghost";
            if (tabMaterialsBtn) tabMaterialsBtn.className = "btn btn--small btn--ghost";
        });

        tabMaterialsBtn?.addEventListener("click", () => {
            if (boardTab) boardTab.style.display = "none";
            if (notesTab) notesTab.style.display = "none";
            if (materialsTab) materialsTab.style.display = "flex";
            tabMaterialsBtn.className = "btn btn--small btn--primary";
            if (tabBoardBtn) tabBoardBtn.className = "btn btn--small btn--ghost";
            if (tabNotesBtn) tabNotesBtn.className = "btn btn--small btn--ghost";
        });

        // Whiteboard tool buttons
        document.getElementById("wbColorPicker")?.addEventListener("change", (e) => {
            setWhiteboardColor(e.target.value);
            setWhiteboardTool("pen");
        });

        document.getElementById("wbPenBtn")?.addEventListener("click", () => {
            setWhiteboardTool("pen");
        });

        document.getElementById("wbHighlighterBtn")?.addEventListener("click", () => {
            setWhiteboardTool("highlighter");
        });

        document.getElementById("wbEraserBtn")?.addEventListener("click", () => {
            setWhiteboardTool("eraser");
        });

        document.getElementById("wbClearBtn")?.addEventListener("click", () => {
            clearWhiteboard();
        });

        document.getElementById("wbSyncBtn")?.addEventListener("click", () => {
            saveWhiteboardToCloud();
        });

        document.getElementById("classroomLaunchNewTabBtn")?.addEventListener("click", () => {
            const activeBooking = getCurrentClassroomBooking();
            const url = getClassroomMeetingUrl(activeBooking);
            window.open(url, "_blank", "noopener,noreferrer");
        });

        document.getElementById("saveClassroomNotesBtn")?.addEventListener("click", async (event) => {
            const notesTextarea = document.getElementById("classroomNotesTextarea");
            const statusMsg = document.getElementById("classroomStatusMsg");
            const activeBooking = getCurrentClassroomBooking();
            if (!activeBooking || !activeBooking.id) {
                if (statusMsg) setStatus(statusMsg, "Notes saved locally for this session.", "success");
                return;
            }
            const notesValue = (notesTextarea?.value || "").trim();
            await withButtonLoading(event.currentTarget, "Saving...", async () => {
                await window.db.collection("bookings").doc(activeBooking.id).set({
                    classroomNotes: notesValue,
                    updatedAt: Date.now()
                }, { merge: true });
                activeBooking.classroomNotes = notesValue;
                if (statusMsg) setStatus(statusMsg, "Classroom notes saved to lesson record!", "success");
            }).catch((err) => {
                if (statusMsg) setStatus(statusMsg, err.message || "Failed to save notes.", "error");
            });
        });

        async function hasPriorStudentBooking(studentUid, email) {
            if (!window.db || !studentUid) return false;
            const bookings = new Map();
            const uidSnap = await window.db
                .collection("bookings")
                .where("studentUid", "==", studentUid)
                .get();
            uidSnap.forEach((doc) => bookings.set(doc.id, doc.data() || {}));
            const normalizedEmail = String(email || "").trim().toLowerCase();
            if (normalizedEmail && uidSnap.empty) {
                const emailSnap = await window.db
                    .collection("bookings")
                    .where("email", "==", normalizedEmail)
                    .get();
                emailSnap.forEach((doc) => bookings.set(doc.id, doc.data() || {}));
            }
            return Array.from(bookings.values()).some((booking) => {
                return String(booking.status || "booked").toLowerCase() !== "canceled";
            });
        }

        els.bookingForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            if (!isStudentSignedIn()) {
                setStatus(els.bookingMsg, "Please sign in as a student before booking.", "error");
                els.studentAuthModal?.classList.add("modal--open");
                return;
            }

            if (state.bookingSubmissionInFlight) {
                setStatus(els.bookingMsg, "This booking request is already being processed.", "error");
                return;
            }
            state.bookingSubmissionInFlight = true;
            if (els.bookingSubmit) els.bookingSubmit.disabled = true;
            try {

            const freshProfileSnap = await window.db.collection("users").doc(state.currentUser.uid).get();
            const profile = freshProfileSnap.exists ? (freshProfileSnap.data() || {}) : (state.studentProfile || {});
            state.studentProfile = profile;
            const email = (state.currentUser.email || "").trim().toLowerCase();
            const hasPriorBooking = profile.trialUsed === true
                ? true
                : await hasPriorStudentBooking(state.currentUser.uid, email);
            const isTrial = !hasPriorBooking;
            if (hasPriorBooking && profile.trialUsed !== true) {
                const trialUsedAt = Date.now();
                await window.db.collection("users").doc(state.currentUser.uid).set({
                    trialUsed: true,
                    trialUsedAt,
                    updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
                }, { merge: true });
                state.studentProfile = {
                    ...profile,
                    trialUsed: true,
                    trialUsedAt,
                };
                updateStudentAccountUi();
            }
            const name = getStudentName();
            const phone = getStudentPhone();

            await withAppLoading("Confirming booking...", () => submitGuestBooking({
                db: window.db,
                bookingSettings: state.bookingSettings,
                contactSettings: state.contactSettings,
                getLocalTimezone,
                selectedSlotMs: state.selectedSlotMs,
                selectedDate: window.selectedDate,
                selectedTime: window.selectedTime,
                formValues: {
                    name,
                    email,
                    phone,
                    notes: "",
                    reasonLabels: [],
                    reason: "",
                    level: "",
                    lessonsPerMonth: "",
                    honeypot: (els.bookingWebsite?.value || "").trim(),
                    studentTimeZone: getLocalTimezone(),
                    studentLocale: navigator.language || "",
                    countryHint: "",
                    recaptchaReady: true,
                    studentUid: state.currentUser.uid,
                    isFreeTrial: isTrial,
                },
                bookingSubmit: els.bookingSubmit,
                bookingSubmitLabel: els.bookingSubmit?.querySelector(".btn__label"),
                bookingMsg: els.bookingMsg,
                bookingSuccessModal: els.bookingSuccessModal,
                bookingSuccessText: els.bookingSuccessText,
                bookingSuccessWhatsAppBtn: els.bookingSuccessWhatsAppBtn,
                bookingSuccessTrialIntro: els.bookingSuccessTrialIntro,
                bookingStatusEmail: els.bookingStatusEmail,
                refreshCalendarAvailability: async () => {
                    await refreshRuntimeBusyBlocks();
                    return state.busySyncReady;
                },
                findBookingConflict: async (slotMs) => {
                    await refreshRuntimeBusyBlocks();
                    return findBookingConflict(slotMs, bookingDeps());
                },
                buildBookingSelects: renderBookingCalendar,
                createBookingViaAppsScript: window.createBookingViaAppsScript,
                commitBookingWithBilling: commitBookingWithReservation,
                buildWhatsAppUrl,
                loadBookingStatus,
                isLocalDevHost,
            }));
            await loadStudentBookings();
            } catch (error) {
                setStatus(els.bookingMsg, error.message || "Booking failed. Please try again.", "error");
            } finally {
                state.bookingSubmissionInFlight = false;
                updateBookingSubmitState();
            }
        });

        if (els.studentRatingSelect && !els.studentRatingSelect.querySelector("option[value='1']")) {
            els.studentRatingSelect.insertAdjacentHTML(
                "beforeend",
                '<option value="2">⭐⭐ (2/5 Needs Improvement)</option><option value="1">⭐ (1/5 Poor)</option>'
            );
        }

        const reviewCharacterCount = document.getElementById("studentReviewCharacterCount");
        const reviewPreview = document.getElementById("studentReviewPreview");
        const updateReviewPreview = () => {
            const text = (els.studentReviewText?.value || "").trim();
            if (reviewCharacterCount) reviewCharacterCount.textContent = String(els.studentReviewText?.value.length || 0);
            if (!reviewPreview) return;
            reviewPreview.hidden = !text;
            reviewPreview.innerHTML = text
                ? `<span>${"★".repeat(Number(els.studentRatingSelect?.value || 5))}${"☆".repeat(5 - Number(els.studentRatingSelect?.value || 5))}</span><p>${escapeHtml(text)}</p>`
                : "";
        };
        els.studentReviewText?.addEventListener("input", updateReviewPreview);
        els.studentRatingSelect?.addEventListener("change", updateReviewPreview);

        document.getElementById("studentReviewDraftBtn")?.addEventListener("click", () => {
            const goal = (document.getElementById("studentReviewGoal")?.value || "").trim();
            const progress = (document.getElementById("studentReviewProgress")?.value || "").trim();
            const recommendation = document.getElementById("studentReviewRecommend")?.value || "yes";
            const traits = Array.from(document.querySelectorAll("[data-review-trait]:checked"))
                .map((input) => input.value);
            const sentences = [];
            if (goal) sentences.push(`I started lessons with Jaffer because I wanted to improve ${goal}.`);
            if (traits.length) sentences.push(`I especially appreciate his ${traits.join(", ")}.`);
            if (progress) sentences.push(`Since starting the lessons, I have improved my ${progress}.`);
            if (recommendation === "yes") {
                sentences.push("I would recommend Jaffer to anyone who wants to learn practical Palestinian Arabic.");
            } else if (recommendation === "maybe") {
                sentences.push("The lessons may be a good fit for students with similar learning goals.");
            } else {
                sentences.push("I think the learning experience could be improved further.");
            }
            if (!sentences.length) {
                setStatus(els.studentReviewMsg, "Add your goal or choose what stood out first.", "error");
                return;
            }
            if (els.studentReviewText) {
                els.studentReviewText.value = sentences.join(" ");
                els.studentReviewText.focus();
                updateReviewPreview();
            }
            setStatus(els.studentReviewMsg, "Draft created. Please edit it so it reflects your honest experience.", "success");
        });

        els.studentReviewForm?.addEventListener("submit", async (event) => {
            event.preventDefault();
            const profile = state.studentProfile || {};
            if (profile.reviewRequested !== true || profile.hasSubmittedReview === true) {
                setStatus(els.studentReviewMsg, "Review is not available right now.", "error");
                syncStudentReviewUi();
                return;
            }
            const rating = Number(els.studentRatingSelect?.value || 5);
            const country = (els.studentReviewCountry?.value || "").trim();
            const tag = (els.studentReviewTag?.value || "").trim();
            const text = (els.studentReviewText?.value || "").trim();
            if (text.length < 20) {
                setStatus(els.studentReviewMsg, "Please write at least 20 characters.", "error");
                return;
            }

            const user = state.currentUser;
            const name = getStudentName() || user?.displayName || "Student";
            const newReview = {
                id: user?.uid || `rev_${Date.now()}`,
                name,
                country: country || "🌐 Student",
                rating,
                tag: tag || "Arabic Lesson",
                date: new Date().toLocaleDateString("en-US", { month: "short", year: "numeric" }),
                text,
                avatar: name.substring(0, 2).toUpperCase(),
                source: "Student Review",
                studentUid: user?.uid || null,
                createdAt: Date.now(),
            };

            try {
                await withButtonLoading(els.studentReviewSubmit, "Submitting...", async () => {
                    await addReviewToCloud(window.db, newReview);
                    state.reviews.unshift(newReview);
                    saveLocalReviews("teacher_reviews_v1", state.reviews);
                    renderReviewsUi();

                    const key = `review_submitted_${user?.uid || user?.email || "guest"}`;
                    localStorage.setItem(key, "true");
                    if (user?.uid && window.db) {
                        try {
                            await window.db.collection("users").doc(user.uid).set({
                                hasSubmittedReview: true,
                                reviewRequested: false,
                                reviewSubmittedAt: Date.now(),
                            }, { merge: true });
                            state.studentProfile = {
                                ...(state.studentProfile || {}),
                                hasSubmittedReview: true,
                                reviewRequested: false,
                                reviewSubmittedAt: Date.now(),
                            };
                        } catch (uErr) {
                            console.warn("Could not update hasSubmittedReview on user profile:", uErr);
                        }
                    }
                    syncStudentReviewUi();
                });
            } catch (error) {
                let msg = error.message || "Could not submit review.";
                try {
                    const parsed = JSON.parse(msg);
                    if (parsed.error) msg = parsed.error;
                } catch (_) {}
                setStatus(els.studentReviewMsg, msg, "error");
            }
        });

        els.studentReviewPromptWrite?.addEventListener("click", () => {
            if (els.studentReviewPrompt) els.studentReviewPrompt.hidden = true;
            els.studentReviewCard?.scrollIntoView({ behavior: "smooth", block: "start" });
            window.setTimeout(() => els.studentReviewText?.focus(), 450);
        });

        els.studentReviewPromptLater?.addEventListener("click", () => {
            const key = els.studentReviewPrompt?.dataset.sessionKey;
            if (key) sessionStorage.setItem(key, "true");
            if (els.studentReviewPrompt) els.studentReviewPrompt.hidden = true;
        });

        els.studentReviewPromptDismiss?.addEventListener("click", async () => {
            const user = state.currentUser;
            if (!user?.uid || !window.db) return;
            try {
                await withButtonLoading(els.studentReviewPromptDismiss, "Saving...", async () => {
                    await window.db.collection("users").doc(user.uid).set({
                        reviewRequested: false,
                    }, { merge: true });
                    state.studentProfile = {
                        ...(state.studentProfile || {}),
                        reviewRequested: false,
                    };
                    syncStudentReviewUi();
                });
            } catch (error) {
                setStatus(els.studentReviewPromptMsg, error.message || "Could not close the review request.", "error");
            }
        });

        const selectPaymentPackage = (event) => {
            const card = event.target.closest("[data-package-lessons]");
            if (!card) return;
            document.querySelectorAll("#packagesGrid .package-card, #paymentPackagesGrid .package-card").forEach(c => {
                const matches = c.dataset.packageLessons === card.dataset.packageLessons
                    && c.dataset.packagePrice === card.dataset.packagePrice;
                c.classList.toggle("is-selected", matches);
            });

            const lessons = Number(card.dataset.packageLessons || 0);
            const price = Number(card.dataset.packagePrice || 0);
            if (!(lessons > 0) || !(price > 0)) return;
            const label = card.dataset.packageLabel || `${lessons} Lessons ($${price})`;

            state.selectedPackage = { lessons, price, label };
            const display = document.getElementById("selectedPackageDisplay");
            if (display) display.textContent = label;
            if (els.studentPaypalLink) {
                els.studentPaypalLink.disabled = !els.studentPaypalLink.dataset.paypalBase;
            }
            const selectionMsg = document.getElementById("paymentPackageSelectionMsg");
            if (selectionMsg) selectionMsg.textContent = `${label} selected. The teacher must confirm your payment.`;
        };
        document.getElementById("packagesGrid")?.addEventListener("click", selectPaymentPackage);
        document.getElementById("paymentPackagesGrid")?.addEventListener("click", selectPaymentPackage);

        els.studentPaypalLink?.addEventListener("click", () => {
            if (!state.selectedPackage || !els.studentPaypalLink.dataset.paypalBase) return;
            const packageStep = document.getElementById("studentPaymentPackageStep");
            const warningStep = document.getElementById("studentPaymentWarningStep");
            if (packageStep) packageStep.hidden = true;
            if (warningStep) warningStep.hidden = false;
        });

        document.getElementById("studentPaymentBackBtn")?.addEventListener("click", () => {
            const packageStep = document.getElementById("studentPaymentPackageStep");
            const warningStep = document.getElementById("studentPaymentWarningStep");
            if (packageStep) packageStep.hidden = false;
            if (warningStep) warningStep.hidden = true;
        });

        document.getElementById("studentPaypalContinueBtn")?.addEventListener("click", async () => {
            if (!state.selectedPackage || !els.studentPaypalLink?.dataset.paypalBase) return;
            const paymentTab = window.open("about:blank", "_blank");
            if (!paymentTab) {
                showAppToast("Allow pop-ups for this site, then click Open PayPal again.", "warning");
                return;
            }
            paymentTab.opener = null;
            try {
                await requestFullCourseAccess();
                const paymentUrl = buildPayPalPackageUrl(
                    els.studentPaypalLink.dataset.paypalBase,
                    state.selectedPackage.price
                );
                if (!paymentUrl) throw new Error("The teacher has not configured a valid PayPal link.");
                paymentTab.location.replace(paymentUrl);
                updateCourseAccessRequestUi();
            } catch (error) {
                paymentTab.close();
                const selectionMsg = document.getElementById("paymentPackageSelectionMsg");
                if (selectionMsg) setStatus(selectionMsg, error.message || "Could not prepare the payment.", "error");
            }
        });

        document.getElementById("requestCourseAccessBtn")?.addEventListener("click", async (event) => {
            await withButtonLoading(event.currentTarget, "Sending...", async () => {
                await requestFullCourseAccess();
            });
        });

        document.getElementById("packageWhatsAppBtn")?.addEventListener("click", () => {
            const pkg = state.selectedPackage;
            if (!pkg) return;
            const studentName = getStudentName() || (state.currentUser?.email || "Student");
            const message = `Hello Jaffer! I am ${studentName}. I would like to pay/paid for the package: ${pkg.label}. Please confirm and add credits to my account.`;
            const url = buildWhatsAppUrl(state.contactSettings, message);
            if (!url) {
                const msgEl = document.getElementById("courseAccessRequestMsg");
                if (msgEl) setStatus(msgEl, "Teacher WhatsApp number is not configured yet in contact settings.", "error");
                return;
            }
            window.open(url, "_blank", "noopener,noreferrer");
        });

        els.preplyBioToggleBtn?.addEventListener("click", () => {
            const textEl = els.preplyBioText;
            const toggleTextEl = els.preplyBioToggleText;
            const chevronEl = els.preplyBioToggleChevron;
            const fadeEl = els.bioFadeOverlay;

            if (!textEl) return;

            const isCollapsed = textEl.style.maxHeight === "180px" || !textEl.style.maxHeight;
            if (isCollapsed) {
                textEl.style.maxHeight = `${textEl.scrollHeight}px`;
                if (toggleTextEl) toggleTextEl.textContent = "Read less";
                if (chevronEl) chevronEl.style.transform = "rotate(180deg)";
                if (fadeEl) fadeEl.style.opacity = "0";
            } else {
                textEl.style.maxHeight = "180px";
                if (toggleTextEl) toggleTextEl.textContent = "Read more";
                if (chevronEl) chevronEl.style.transform = "rotate(0deg)";
                if (fadeEl) fadeEl.style.opacity = "1";
            }
        });
    }

    return {
        wireStudentActions,
    };
}
