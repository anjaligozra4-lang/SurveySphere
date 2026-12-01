import { Route, Routes } from 'react-router-dom';

export default function App() {
  return (
    <Routes>
      <Route
        path="*"
        element={
          <div className="min-h-screen bg-[#F2F0E9] text-[#0B3048] flex items-center justify-center p-6">
            <div className="max-w-lg w-full rounded-2xl bg-[#0B3048] text-[#F2F0E9] p-8 shadow-lg">
              <div className="inline-flex items-center gap-2 rounded-full bg-[#B9F12F] px-3 py-1 text-xs font-semibold text-[#0B3048]">
                SurveySphere
              </div>
              <h1 className="mt-4 text-2xl font-bold">SurveySphere Platform Initializing</h1>
              <p className="mt-2 text-sm text-[#F2F0E9]/80">
                Phase 0 environment & application foundation ready.
              </p>
            </div>
          </div>
        }
      />
    </Routes>
  );
}
