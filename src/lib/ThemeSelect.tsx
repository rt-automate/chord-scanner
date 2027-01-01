import { setTheme, useTheme, type Theme } from './theme'

export const ThemeSelect = ({ className = '' }: { className?: string }) => (
  <select aria-label="Colors" className={`field ${className}`} value={useTheme()} onChange={(e) => setTheme(e.target.value as Theme)}>
    <option value="device">Same as device</option>
    <option value="light">Light</option>
    <option value="dark">Dark</option>
  </select>
)
