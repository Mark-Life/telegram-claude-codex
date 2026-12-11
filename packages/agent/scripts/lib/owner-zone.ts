/** The zone's offset from UTC at `now`, as `UTC+02:00`. */
const offsetAt = (zone: string, now: Date) => {
  const name =
    new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      timeZoneName: "longOffset",
    })
      .formatToParts(now)
      .find((part) => part.type === "timeZoneName")?.value ?? "GMT";
  return name === "GMT" ? "UTC+00:00" : name.replace("GMT", "UTC");
};

/** How the query tool names the owner's zone, so "today" is their day. */
export const ownerZoneText = (zone: string, now: Date) =>
  `the owner's zone is ${zone}, ${offsetAt(zone, now)} now`;
