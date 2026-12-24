import { Outlet } from "react-router-dom"

export const PublicLayout = () => (
  <div className="bg-background flex min-h-full items-center justify-center p-4">
    <div className="w-full max-w-md">
      <Outlet />
    </div>
  </div>
)
