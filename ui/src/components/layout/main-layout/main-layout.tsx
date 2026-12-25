import { Outlet } from "react-router-dom"

import { MainSidebar } from "../navigation"
import { Shell } from "../shell"

export const MainLayout = () => (
  <Shell sidebar={<MainSidebar />}>
    <div className="p-4 pb-10">
      <Outlet />
    </div>
  </Shell>
)
