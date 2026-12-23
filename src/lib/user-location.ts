import * as Location from 'expo-location';
import { canUsePermission, permissionGuidance, resolveDevicePermission } from '@/lib/native-permission-policy';

export type UserLocation = {
  city: string | null;
  district: string | null;
  region: string | null;
  country: string | null;
  label: string;
};

export function readLocationPermission(explicitAction = false) {
  return resolveDevicePermission(
    () => Location.getForegroundPermissionsAsync(),
    () => Location.requestForegroundPermissionsAsync(),
    explicitAction,
  );
}

/** Only called for an explicit Near me action. Keep the city-level result,
 * not raw coordinates, and never send those coordinates to OutNow. */
export async function getUserLocation(): Promise<UserLocation> {
  const permission = await readLocationPermission(true);
  if (!canUsePermission(permission)) throw new Error(permissionGuidance('Location', permission));
  if (!await Location.hasServicesEnabledAsync()) throw new Error('Location services are off. You can search by city or venue instead.');
  const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low });
  const places = await Location.reverseGeocodeAsync({
    latitude: fix.coords.latitude,
    longitude: fix.coords.longitude,
  });
  const place = places[0];
  const city = place?.city || place?.subregion || place?.district || null;
  const district = place?.district || place?.subregion || null;
  const region = place?.region || null;
  const country = place?.country || null;
  const label = city || district || region;
  if (!label) throw new Error('Could not identify your local area. Search by city or venue instead.');
  return { city, district, region, country, label };
}

export function eventMatchesUserLocation(
  event: { location?: string | null; venue?: string | null },
  userLocation: UserLocation | null,
) {
  if (!userLocation) return false;
  const haystack = `${event.location || ''} ${event.venue || ''}`.toLowerCase();
  const candidates = [userLocation.city, userLocation.district, userLocation.region]
    .map(value => String(value || '').trim().toLowerCase())
    .filter(value => value.length >= 3);
  return candidates.some(value => haystack.includes(value));
}
