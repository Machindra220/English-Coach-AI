import { Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppLayout } from "@/layouts/AppLayout";
import { DashboardPage } from "@/pages/DashboardPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { PageErrorBoundary, lazyPage } from "@/lib/lazyPage";
import { ApiError } from "@/services/api/client";
import { AuthProvider } from "@/auth/AuthProvider";
import { RequireAuth } from "@/auth/RequireAuth";
import { LoginPage } from "@/pages/LoginPage";

// The sign-in page and the dashboard are part of the first download; every other page is loaded when it is opened.
const AccountPage = lazyPage(() => import("@/pages/AccountPage"), "AccountPage");
const AnalyticsPage = lazyPage(() => import("@/pages/AnalyticsPage"), "AnalyticsPage");
const GuidePage = lazyPage(() => import("@/pages/GuidePage"), "GuidePage");
const HistoryPage = lazyPage(() => import("@/pages/HistoryPage"), "HistoryPage");
const LearningCollectionPage = lazyPage(() => import("@/pages/learning/LearningCollectionPage"), "LearningCollectionPage");
const LearningAnalyticsPage = lazyPage(() => import("@/pages/learning/LearningAnalyticsPage"), "LearningAnalyticsPage");
const LearningGoalsPage = lazyPage(() => import("@/pages/learning/LearningGoalsPage"), "LearningGoalsPage");
const LearningJournalPage = lazyPage(() => import("@/pages/learning/LearningJournalPage"), "LearningJournalPage");
const LearningOverviewPage = lazyPage(() => import("@/pages/learning/LearningOverviewPage"), "LearningOverviewPage");
const LearningStudioPage = lazyPage(() => import("@/pages/learning/LearningStudioPage"), "LearningStudioPage");
const VoiceLearningPage = lazyPage(() => import("@/pages/learning/VoiceLearningPage"), "VoiceLearningPage");
const ExplainPage = lazyPage(() => import("@/pages/learning/ExplainPage"), "ExplainPage");
const ListenPage = lazyPage(() => import("@/pages/learning/ListenPage"), "ListenPage");
const MistakeNotebookPage = lazyPage(() => import("@/pages/MistakeNotebookPage"), "MistakeNotebookPage");
const NewCollectionPage = lazyPage(() => import("@/pages/learning/NewCollectionPage"), "NewCollectionPage");
const PracticePage = lazyPage(() => import("@/pages/PracticePage"), "PracticePage");
const PresentationCoachPage = lazyPage(() => import("@/pages/PresentationCoachPage"), "PresentationCoachPage");
const RegisterPage = lazyPage(() => import("@/pages/RegisterPage"), "RegisterPage");
const RevisionPage = lazyPage(() => import("@/pages/learning/RevisionPage"), "RevisionPage");
const SessionDetailPage = lazyPage(() => import("@/pages/SessionDetailPage"), "SessionDetailPage");
const SettingsPage = lazyPage(() => import("@/pages/SettingsPage"), "SettingsPage");
const VocabularyPage = lazyPage(() => import("@/pages/VocabularyPage"), "VocabularyPage");
const WritingPracticePage = lazyPage(() => import("@/pages/WritingPracticePage"), "WritingPracticePage");

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // The backend often runs on this computer, so "offline" doesn't mean that it can't answer.
        networkMode: "always",
        refetchOnReconnect: true,
        refetchOnWindowFocus: false,
        retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      },
      mutations: { networkMode: "always" },
    },
  });
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route
        path="register"
        element={
          <PageErrorBoundary>
            <Suspense fallback={null}>
              <RegisterPage />
            </Suspense>
          </PageErrorBoundary>
        }
      />
      <Route
        element={
          <RequireAuth>
            <AppLayout />
          </RequireAuth>
        }
      >
        <Route index element={<DashboardPage />} />
        <Route path="practice" element={<PracticePage />} />
        <Route path="presentation" element={<PresentationCoachPage />} />
        <Route path="learning" element={<LearningStudioPage />} />
        <Route path="learning/new" element={<NewCollectionPage />} />
        <Route path="learning/overview" element={<LearningOverviewPage />} />
        <Route path="learning/analytics" element={<LearningAnalyticsPage />} />
        <Route path="learning/goals" element={<LearningGoalsPage />} />
        <Route path="learning/journal" element={<LearningJournalPage />} />
        <Route path="learning/revision" element={<RevisionPage />} />
        <Route path="learning/voice" element={<VoiceLearningPage />} />
        <Route path="learning/voice/:id/:topicId/explain" element={<ExplainPage />} />
        <Route path="learning/voice/:id/:topicId/listen" element={<ListenPage />} />
        <Route path="learning/:id" element={<LearningCollectionPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="history/:id" element={<SessionDetailPage />} />
        <Route path="mistakes" element={<MistakeNotebookPage />} />
        <Route path="sentence-practice" element={<LegacyRedirect to="/mistakes" />} />
        <Route path="vocabulary" element={<VocabularyPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="writing" element={<WritingPracticePage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="guide" element={<GuidePage />} />
        <Route path="account" element={<AccountPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

/** Keeps old links (e.g. /sentence-practice?session=3) working. */
function LegacyRedirect({ to }: { to: string }) {
  const { search } = useLocation();
  return <Navigate to={`${to}${search}`} replace />;
}

const queryClient = createQueryClient();

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
