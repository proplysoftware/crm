export const poundsInput = (pence: bigint) => {
  const value = (pence < 0n ? -pence : pence).toString().padStart(3, "0")
  return (pence < 0n ? "-" : "") + value.slice(0, -2) + "." + value.slice(-2)
}
export const sterling = (pence: bigint) => {
  const [units, fraction] = poundsInput(pence < 0n ? -pence : pence).split(".")
  return (pence < 0n ? "−£" : "£") + BigInt(units ?? "0").toLocaleString("en-GB") + "." + fraction
}
export const penceFromInput = (value: string) => {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(value.trim())
  if (!match?.[1]) throw new Error("Enter pounds with up to two decimal places.")
  return BigInt(match[1] + (match[2] ?? "").padEnd(2, "0")).toString()
}
export const displayDate = (day: string) =>
  new Date(day).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/London",
  })
export const words = (label: string) =>
  label.slice(0, 1).toUpperCase() + label.slice(1).replaceAll("_", " ")
