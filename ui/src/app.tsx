import { DashboardApp } from "./dashboard-app"
import "./i18n/config"
import "./index.css"

const app = new DashboardApp()

function App() {
  return <div className="contents">{app.render()}</div>
}

export default App
