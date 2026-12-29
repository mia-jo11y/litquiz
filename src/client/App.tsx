import { Navigate, Route, Routes } from "react-router-dom";
import Home from "./pages/Home";
import Join from "./pages/Join";
import Player from "./pages/Player";
import Admin from "./pages/Admin";
import QuizEditor from "./pages/QuizEditor";
import HostRoom from "./pages/HostRoom";

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/join" element={<Join />} />
      <Route path="/play/:code" element={<Player />} />
      <Route path="/admin" element={<Admin />} />
      <Route path="/admin/quiz/new" element={<QuizEditor />} />
      <Route path="/admin/quiz/:id" element={<QuizEditor />} />
      <Route path="/host/:code" element={<HostRoom />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
