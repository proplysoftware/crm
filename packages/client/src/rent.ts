const PENCE_PER_POUND = 100n

export function poundsText(pence: bigint) {
  const pounds = pence / PENCE_PER_POUND
  const pennies = pence % PENCE_PER_POUND
  return pounds.toString() + "." + pennies.toString().padStart(2, "0")
}

export function rentAmount(pence: bigint) {
  const amount = pence < 0n ? -pence : pence
  return (
    (pence < 0n ? "−£" : "£") +
    (amount / PENCE_PER_POUND).toLocaleString("en-GB") +
    "." +
    (amount % PENCE_PER_POUND).toString().padStart(2, "0")
  )
}

export function rentPence(text: string) {
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(text))
    throw new Error("Enter a pound amount with no more than two decimal places.")
  const [whole, fraction = ""] = text.split(".")
  return BigInt(whole ?? "0") * PENCE_PER_POUND + BigInt(fraction.padEnd(2, "0"))
}
