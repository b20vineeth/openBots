import { createContext, useContext, useState } from "react"
import { Route, Routes, useNavigate } from "react-router-dom"

const ThemeContext = createContext("light")

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  return <ThemeContext.Provider value="dark">{children}</ThemeContext.Provider>
}

export default function App() {
  const { theme } = useContext(ThemeContext)
  const navigate = useNavigate()
  const handleClick = () => navigate("/next")
  return (
    <Routes>
      <Route path="/home" element={<Home />} />
      <Route path="/about" element={<About />} />
    </Routes>
  )
}

function Home() {
  return <div>home</div>
}

function About() {
  const [open, setOpen] = useState(false)
  return <div>{open ? "open" : "closed"}</div>
}
