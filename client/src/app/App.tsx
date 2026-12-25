import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { RequireAuth } from "../components/RequireAuth";
import Login from "../pages/Login";
import Dashboard from "../pages/Dashboard";
import Curriculum from "../pages/Curriculum";
import Learning from "../pages/Learning";
import Practice from "../pages/Practice";
import Exercise from "../pages/Exercise";
import Lab from "../pages/Lab";
import LabExercise from "../pages/LabExercise";
import Interviews from "../pages/Interviews";
import InterviewSession from "../pages/InterviewSession";
import Tracks from "../pages/Tracks";
import TrackUnit from "../pages/TrackUnit";
import TrackQuestion from "../pages/TrackQuestion";
import Assessments from "../pages/Assessments";
import Revision from "../pages/Revision";
import RevisionSession from "../pages/RevisionSession";
import Schedule from "../pages/Schedule";
import { Analytics, NotFound, Settings } from "../pages/Sections";

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/curriculum" element={<Curriculum />} />
          <Route path="/learning" element={<Learning />} />
          <Route path="/learning/:skillId/:topicId/:subtopicId?" element={<Learning />} />
          <Route path="/practice" element={<Practice />} />
          <Route path="/practice/interviews" element={<Interviews />} />
          <Route path="/practice/interviews/:sessionId" element={<InterviewSession />} />
          <Route path="/practice/tracks/:kind" element={<Tracks />} />
          <Route path="/practice/tracks/:kind/learn/:unitId" element={<TrackUnit />} />
          <Route path="/practice/tracks/:kind/q/:questionId" element={<TrackQuestion />} />
          <Route path="/practice/:exerciseId" element={<Exercise />} />
          <Route path="/lab" element={<Lab />} />
          <Route path="/lab/:exerciseId" element={<LabExercise />} />
          <Route path="/assessments" element={<Assessments />} />
          <Route path="/revision" element={<Revision />} />
          <Route path="/revision/:revisionId" element={<RevisionSession />} />
          <Route path="/schedule" element={<Schedule />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Route>
    </Routes>
  );
}
