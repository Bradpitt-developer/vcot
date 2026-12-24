import AsyncStorage from "@react-native-async-storage/async-storage";

const MAIN_ADMIN_KEY = "@silai-saathi/main-admin-password";

let cachedPassword: string | null = null;

export async function loadMainAdminPassword(): Promise<string | null> {
  if (cachedPassword) return cachedPassword;
  try {
    cachedPassword = await AsyncStorage.getItem(MAIN_ADMIN_KEY);
  } catch (error) {
    console.warn("Could not read the remembered main admin access.", error);
  }
  return cachedPassword;
}

export async function saveMainAdminPassword(password: string): Promise<void> {
  cachedPassword = password;
  try {
    await AsyncStorage.setItem(MAIN_ADMIN_KEY, password);
  } catch (error) {
    console.warn("Could not remember main admin access on this device.", error);
  }
}

export async function clearMainAdminPassword(): Promise<void> {
  cachedPassword = null;
  try {
    await AsyncStorage.removeItem(MAIN_ADMIN_KEY);
  } catch (error) {
    console.warn("Could not clear remembered main admin access.", error);
  }
}
