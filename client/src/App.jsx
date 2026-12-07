import { Navigate, Route, Routes } from 'react-router-dom';
import PlayAI from './pages/PlayAI.jsx';
import Review from './pages/Review.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/play/ai" element={<PlayAI />} />
      <Route path="/review/:id" element={<Review />} />
      <Route path="*" element={<Navigate to="/play/ai" replace />} />
    </Routes>
  );
}
