import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { RecalcProvider } from './context/RecalcContext';
import LandingPage from './pages/LandingPage';
import HowItWorksPage from './pages/HowItWorksPage';
import SignupPage from './pages/SignupPage';
import LoginPage from './pages/LoginPage';
import VerifyEmailPage from './pages/VerifyEmailPage';
import OAuthCallback from './pages/OAuthCallback';
import ResetPasswordPage from './pages/ResetPasswordPage';
import OnboardingPage from './pages/OnboardingPage';
import DashboardPage from './pages/DashboardPage';
import ProfilePage from './pages/ProfilePage';
import CounsellorPage from './pages/CounsellorPage';
import ShortlistPage from './pages/ShortlistPage';
import DiscoverPage from './pages/DiscoverPage';
import ApplicationPage from './pages/ApplicationPage';
import StrategyPage from './pages/StrategyPage';
import ApplicationsResolverPage from './pages/applications/ApplicationsResolverPage';
import ApplicationHubLayout from './pages/applications/ApplicationHubLayout';
import OverviewRoute from './pages/applications/routes/OverviewRoute';
import SopRoute from './pages/applications/routes/SopRoute';
import ResumeRoute from './pages/applications/routes/ResumeRoute';
import InterviewRoute from './pages/applications/routes/InterviewRoute';
import ChecklistRoute from './pages/applications/routes/ChecklistRoute';
import SubmitRoute from './pages/applications/routes/SubmitRoute';
import DocumentsPage from './pages/DocumentsPage';

function App() {
  return (
    <RecalcProvider>
      <Router>
        <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/how-it-works" element={<HowItWorksPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/auth/callback" element={<OAuthCallback />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/onboarding" element={<OnboardingPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/profile" element={<ProfilePage />} />
        <Route path="/counsellor" element={<CounsellorPage />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/shortlist" element={<ShortlistPage />} />
        <Route path="/shortlist/:universityId" element={<ShortlistPage />} />
        <Route path="/application/:universityId" element={<ApplicationPage />} />
        <Route path="/applications" element={<ApplicationsResolverPage />} />
        <Route path="/applications/:universityId" element={<ApplicationHubLayout />}>
          <Route path="overview" element={<OverviewRoute />} />
          <Route path="sop" element={<SopRoute />} />
          <Route path="resume" element={<ResumeRoute />} />
          <Route path="interview" element={<InterviewRoute />} />
          <Route path="checklist" element={<ChecklistRoute />} />
          <Route path="submit" element={<SubmitRoute />} />
        </Route>
        <Route path="/documents" element={<DocumentsPage />} />
        <Route path="/strategy" element={<StrategyPage />} />
        </Routes>
      </Router>
    </RecalcProvider>
  );
}

export default App;
