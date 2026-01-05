/**
 * Validators borrowed and adapted from common DNS registry standards (like is-a-dev).
 */

// Regex for IPv4 address
const IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;

// Regex for valid hostname (RFC 1123)
const HOSTNAME_REGEX = /^(([a-zA-Z0-9]|[a-zA-Z0-9][a-zA-Z0-9\-]*[a-zA-Z0-9])\.)*([A-Za-z0-9]|[A-Za-z0-9][A-Za-z0-9\-]*[A-Za-z0-9])$/;

// Regex for URL (HTTP/HTTPS)
const URL_REGEX = /^https?:\/\/(?:www\.)?[-a-zA-Z0-9@:%._\+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b(?:[-a-zA-Z0-9()@:%_\+.~#?&\/=]*)$/;

export const Validators = {
  isValidIP: (ip: string): boolean => {
    return IPV4_REGEX.test(ip);
  },

  isValidHostname: (hostname: string): boolean => {
    return HOSTNAME_REGEX.test(hostname);
  },

  isValidUrl: (url: string): boolean => {
    return URL_REGEX.test(url);
  },

  isValidTXT: (text: string): boolean => {
    // TXT records generally allow any visible ASCII characters, 
    // but usually shouldn't be empty or excessively long for a single string.
    return text.length > 0 && text.length < 255;
  },
  
  isValidMX: (value: string): boolean => {
    // Basic MX validation: Priority + Hostname (e.g., "10 mail.google.com")
    // Or just hostname if we handle priority separately. 
    // Here we assume simple hostname or "10 hostname" format.
    const parts = value.split(' ');
    if (parts.length === 2) {
        return !isNaN(Number(parts[0])) && HOSTNAME_REGEX.test(parts[1]);
    }
    return HOSTNAME_REGEX.test(value);
  },

  isValidNS: (nameserver: string): boolean => {
    // NS records are hostnames (e.g., ns1.digitalocean.com)
    return HOSTNAME_REGEX.test(nameserver);
  }
};
