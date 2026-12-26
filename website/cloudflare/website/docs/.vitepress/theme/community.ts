// These values are public in the rendered site. Builds without them use the feedback form.
export function community(number = '', link = '') {
  if (/^\d{5,12}$/.test(number) && /^https:\/\/(?:[a-z0-9-]+\.)*qq\.com\//i.test(link)) {
    return { number, link }
  }
  return { number: '', link: '' }
}
