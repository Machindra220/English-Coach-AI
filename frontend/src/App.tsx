import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { AppLayout } from "@/layouts/AppLayout";
import { DashboardPage } from "@/pages/DashboardPage";
import { HistoryPage } from "@/pages/HistoryPage";
import { NotFoundPage } from "@/pages/NotFoundPage";
import { PracticePage } from "@/pages/PracticePage";
import { PresentationCoachPage } from "@/pages/PresentationCoachPage";
import { AnalyticsPage } from "@/pages/AnalyticsPage";
import { MistakeNotebookPage } from "@/pages/MistakeNotebookPage";
import { VocabularyPage } from "@/pages/VocabularyPage";
import { SessionDetailPage } from "@/pages/SessionDetailPage";
import { SettingsPage } from "@/pages/SettingsPage";
import { GuidePage } from "@/pages/GuidePage";
import { WritingPracticePage } from "@/pages/WritingPracticePage";
import { ApiError } from "@/services/api/client";

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: false,
        retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
      },
    },
  });
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route index element={<DashboardPage />} />
        <Route path="practice" element={<PracticePage />} />
        <Route path="presentation" element={<PresentationCoachPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="history/:id" element={<SessionDetailPage />} />
        <Route path="mistakes" element={<MistakeNotebookPage />} />
        <Route path="sentence-practice" element={<LegacyRedirect to="/mistakes" />} />
        <Route path="vocabulary" element={<VocabularyPage />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        <Route path="writing" element={<WritingPracticePage />} />
        <Route path="settings" element={<SettingsPage />} />
        <Route path="guide" element={<GuidePage />} />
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
        <AppRoutes />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
