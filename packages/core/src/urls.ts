/** Whether an address is a public web page that could be read or linked. */
export function isPageUrl(value: string): boolean {
  // https, a host name ending in a word (so not a numeric address), no
  // sign-in details, and nothing with spaces in it.
  return /^https:\/\/([a-z0-9-]+\.)+[a-z][a-z0-9-]*(:\d+)?([/?#]\S*)?$/i.test(
    value,
  )
}
