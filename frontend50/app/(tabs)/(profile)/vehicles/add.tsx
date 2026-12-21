import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@context/AuthContext";
import api from "@lib/api";
import { createVehicle } from "@lib/vehicles";
import { askForPushSoon } from "@lib/push";
import { track } from "@lib/track";

export default function AddVehicleScreen() {
  const router = useRouter();
  const { refreshUser, user } = useAuth();
  // "first" = this account hasn't finished onboarding yet (no vehicle / no verification).
  useEffect(() => { track("vehicle_add_view", { first: !user?.hasCompletedOnboarding }); }, []);

  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [year, setYear] = useState("");
  const [decodedVinData, setDecodedVinData] = useState<any>({});
  const [trim, setTrim] = useState("");
  const [color, setColor] = useState("");
  const [mileage, setMileage] = useState("");
  const [vin, setVin] = useState("");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  // 1.0.33: only Year / Make / Model up front; the rest behind "More details".
  // 12/20 funnel: 19 opened, 3 saved, 0 blocked — people left without trying.
  const [showDetails, setShowDetails] = useState(false);

  // Log leaving without saving, with how far they got (no typed text sent).
  const savedRef = useRef(false);
  const leaveRef = useRef({ filled: 0, scanned: false, details: false });
  leaveRef.current.filled = [make, model, year, trim, color, mileage, vin, notes].filter((f) => f.trim()).length;
  leaveRef.current.details = showDetails;
  const firstRef = useRef(!user?.hasCompletedOnboarding);
  useEffect(() => () => {
    if (!savedRef.current) track("vehicle_add_leave", { first: firstRef.current, ...leaveRef.current });
  }, []);

  const handleScanVin = () => {
    Alert.alert(
      "Scan VIN",
      "Point your camera at the VIN plate on your dashboard or door jamb",
      [
        {
          text: "Take Photo",
          onPress: async () => {
            try {
              const { status } = await ImagePicker.requestCameraPermissionsAsync();
              if (status !== "granted") {
                Alert.alert("Permission needed", "Please allow camera access.");
                return;
              }
              const result = await ImagePicker.launchCameraAsync({
                allowsEditing: true,
                quality: 0.9,
                base64: true,
              });
              if (result.canceled) return;
              await extractVinFromImage(result.assets[0]);
            } catch (err) {
              Alert.alert("Error", "Could not open camera.");
            }
          },
        },
        {
          text: "Choose from Library",
          onPress: async () => {
            try {
              const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
              if (status !== "granted") {
                Alert.alert("Permission needed", "Please allow photo library access.");
                return;
              }
              const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ["images"],
                allowsEditing: true,
                quality: 0.9,
                base64: true,
              });
              if (result.canceled) return;
              await extractVinFromImage(result.assets[0]);
            } catch (err) {
              Alert.alert("Error", "Could not open photo library.");
            }
          },
        },
        { text: "Cancel", style: "cancel" },
      ]
    );
  };

  const extractVinFromImage = async (asset: any) => {
    try {
      setScanning(true);

      // Step 1 — AI reads the VIN from the image
      const res = await api.post("/api/scan-vin", {
        imageBase64: asset.base64,
        mediaType: asset.mimeType || "image/jpeg",
      });

      const scannedVin = res.data.vin;

      if (!scannedVin) {
        track("vin_scan", { ok: false });
        Alert.alert("No VIN Found", "Couldn't read a VIN from that photo. Try again with better lighting or a closer shot.");
        return;
      }

      setVin(scannedVin);
      leaveRef.current.scanned = true;
      setShowDetails(true); // so they can see the VIN and decoded trim
      track("vin_scan", { ok: true });

      // Step 2 — NHTSA API decodes the VIN for free
      const nhtsaRes = await fetch(
        `https://vpic.nhtsa.dot.gov/api/vehicles/DecodeVinValues/${scannedVin}?format=json`
      );
      const nhtsaData = await nhtsaRes.json();
      const v = nhtsaData.Results?.[0];

      if (v) {
        if (v.Make) setMake(v.Make);
        if (v.Model) setModel(v.Model);
        if (v.ModelYear) setYear(v.ModelYear);
        if (v.Trim) setTrim(v.Trim);
      }

      console.log("NHTSA RAW:", JSON.stringify(v));

      // Store decoded engine data to send on save
      setDecodedVinData({
        engine: v?.DisplacementL && v?.EngineCylinders
          ? `${parseFloat(v.DisplacementL).toFixed(1)}L ${v.EngineCylinders}-Cylinder`
          : null,
        engineCylinders: v?.EngineCylinders || null,
        displacement: v?.DisplacementL || null,
        driveType: v?.DriveType || null,
        trim: v?.Trim || null,
      });

      Alert.alert("VIN Scanned! 🎉", `VIN: ${scannedVin}\n\nVehicle details have been filled in. Please verify and add any missing info.`);
    } catch (err) {
      console.error("VIN SCAN ERROR:", err);
      track("vin_scan", { ok: false, error: true });
      Alert.alert("Error", "Could not scan VIN. Please enter it manually.");
    } finally {
      setScanning(false);
    }
  };

  const handleSave = async () => {
    if (!make.trim() || !model.trim() || !year.trim()) {
      track("vehicle_add_blocked", { reason: "missing_fields" });
      Alert.alert("Almost there", "Add the year, make and model, or scan your VIN.");
      return;
    }

    setLoading(true);
    try {
      await createVehicle({
        make,
        model,
        year: parseInt(year),
        trim,
        color,
        mileage: mileage ? parseInt(mileage) : 0,
        vin,
        notes,
        ...decodedVinData,
      });
      savedRef.current = true;
      track("vehicle_saved", { first: !user?.hasCompletedOnboarding, vin: !!vin, details: showDetails });
      // Pull the fresh user object so hasCompletedOnboarding reflects
      // the backend update immediately, not on next login.
      await refreshUser();
      router.back();
      // Nearly every user adds a vehicle, so this is the main moment to offer
      // notifications (does nothing if already on or "Not now" in the last 7 days).
      askForPushSoon("vehicle");
    } catch (err) {
      console.error("Error creating vehicle:", err);
      track("vehicle_add_error");
      Alert.alert("Error", "Failed to save vehicle.");
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: "#050509" }}>
        <ActivityIndicator size="large" color="#345bff" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: "#050509" }}>
      <KeyboardAwareScrollView contentContainerStyle={{ padding: 20 }} keyboardShouldPersistTaps="handled" bottomOffset={24}>
        {/* HEADER */}
        <View style={{
          flexDirection: "row",
          alignItems: "center",
          marginBottom: 24,
        }}>
          <TouchableOpacity
            onPress={() => router.back()}
            style={{ marginRight: 12 }}
          >
            <Text style={{ color: "#345bff", fontSize: 16 }}>← Back</Text>
          </TouchableOpacity>
          <Text style={styles.title}>Add Vehicle</Text>
        </View>

        {/* VIN SCANNER */}
        <TouchableOpacity
          onPress={handleScanVin}
          disabled={scanning}
          style={{
            backgroundColor: "#345bff",
            borderRadius: 14,
            padding: 18,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 10,
            marginBottom: 24,
          }}
        >
          {scanning ? (
            <>
              <ActivityIndicator color="white" size="small" />
              <Text style={{ color: "white", fontWeight: "700", fontSize: 16 }}>
                Reading VIN...
              </Text>
            </>
          ) : (
            <>
              <MaterialCommunityIcons name="barcode-scan" size={26} color="white" />
              <View>
                <Text style={{ color: "white", fontWeight: "700", fontSize: 16 }}>
                  Scan your VIN
                </Text>
                <Text style={{ color: "#dbe3ff", fontSize: 12, marginTop: 2 }}>
                  Photo of the dash or door sticker. We fill in the rest
                </Text>
              </View>
            </>
          )}
        </TouchableOpacity>

        <Text style={{ color: "#6b7280", fontSize: 13, textAlign: "center", marginBottom: 4 }}>
          or just type these three
        </Text>

        <Text style={styles.label}>Year</Text>
        <TextInput
          style={styles.input}
          value={year}
          onChangeText={(t) => setYear(t.replace(/[^0-9]/g, "").slice(0, 4))}
          placeholder="2018"
          placeholderTextColor="#6b7280"
          keyboardType="number-pad"
          maxLength={4}
        />

        <Text style={styles.label}>Make</Text>
        <TextInput
          style={styles.input}
          value={make}
          onChangeText={setMake}
          placeholder="Ford, Chevy, Toyota..."
          placeholderTextColor="#6b7280"
          autoCapitalize="words"
        />

        <Text style={styles.label}>Model</Text>
        <TextInput
          style={styles.input}
          value={model}
          onChangeText={setModel}
          placeholder="F-150, Silverado, Camry..."
          placeholderTextColor="#6b7280"
          autoCapitalize="words"
        />

        <TouchableOpacity style={styles.saveButton} onPress={handleSave}>
          <Text style={styles.saveButtonText}>🚗 Add Vehicle</Text>
        </TouchableOpacity>

        <TouchableOpacity onPress={() => setShowDetails((s) => !s)} style={{ paddingVertical: 10, alignItems: "center" }}>
          <Text style={{ color: "#345bff", fontSize: 15, fontWeight: "600" }}>
            {showDetails ? "Hide details" : "More details (optional): trim, mileage, VIN…"}
          </Text>
        </TouchableOpacity>

        {showDetails && (<>
        <Text style={styles.label}>Trim</Text>
        <TextInput
          style={styles.input}
          value={trim}
          onChangeText={setTrim}
          placeholder="GT, LT, Sport..."
          placeholderTextColor="#6b7280"
        />

        <Text style={styles.label}>Color</Text>
        <TextInput
          style={styles.input}
          value={color}
          onChangeText={setColor}
          placeholder="Red, Black, Silver..."
          placeholderTextColor="#6b7280"
        />

        <Text style={styles.label}>Mileage</Text>
        <TextInput
          style={styles.input}
          value={mileage}
          onChangeText={setMileage}
          placeholder="50000"
          placeholderTextColor="#6b7280"
          keyboardType="numeric"
        />

        <Text style={styles.label}>VIN</Text>
        <TextInput
          style={styles.input}
          value={vin}
          onChangeText={setVin}
          placeholder="Vehicle Identification Number"
          placeholderTextColor="#6b7280"
          autoCapitalize="characters"
        />

        <Text style={styles.label}>Notes</Text>
        <TextInput
          style={[styles.input, { height: 120 }]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Any additional notes about the vehicle..."
          placeholderTextColor="#6b7280"
          multiline
        />
        <View style={{ height: 40 }} />
        </>)}
      </KeyboardAwareScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 22,
    fontWeight: "bold",
    color: "white",
  },
  label: {
    fontSize: 15,
    fontWeight: "600",
    color: "#9ca3af",
    marginTop: 16,
    marginBottom: 6,
  },
  input: {
    backgroundColor: "#11131a",
    color: "white",
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#252838",
    fontSize: 15,
  },
  saveButton: {
    backgroundColor: "#345bff",
    padding: 16,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 24,
    marginBottom: 8,
  },
  saveButtonText: {
    color: "white",
    fontSize: 17,
    fontWeight: "700",
  },
});