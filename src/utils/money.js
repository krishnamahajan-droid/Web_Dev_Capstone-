// Money is stored as INTEGER PAISE (Rs 10.50 -> 1050). Integers never suffer
// floating-point errors such as 0.1 + 0.2 = 0.30000000000000004.
// The API sends and receives paise; the frontend converts for display/input.
const toPaise = (rupees) => Math.round(Number(rupees) * 100);
const toRupees = (paise) => paise / 100;
const percentOf = (amountPaise, percent) => Math.round((amountPaise * percent) / 100);

module.exports = { toPaise, toRupees, percentOf };
