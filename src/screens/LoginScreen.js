import React, { useState, useRef, useEffect } from 'react';
import { 
  StyleSheet, 
  Text, 
  TextInput, 
  TouchableOpacity, 
  View, 
  Alert, 
  ActivityIndicator, 
  Image, 
  Modal, 
  KeyboardAvoidingView, 
  Platform, 
  ScrollView,
  Animated,
  Keyboard,
  TouchableWithoutFeedback
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import CountryPickerModal, { CountryPickerButton } from '../components/CountryPickerModal';
import { LanguagePill } from '../components/LanguageSelector';
import { useTranslation } from '../i18n';
import { DEFAULT_COUNTRY } from '../services/countryService';
import { 
  loginUser, 
  sendPhoneVerificationCode, 
  verifyPhoneCode, 
  resetPasswordWithPhone,
  isPhoneAlreadyRegistered,
  cleanPhoneDigits
} from '../services/authService';

export default function LoginScreen({ navigation, route }) {
  const { t } = useTranslation();
  const [selectedCountry, setSelectedCountry] = useState(DEFAULT_COUNTRY);
  const [countryModalVisible, setCountryModalVisible] = useState(false);
  const [identifier, setIdentifier] = useState(route?.params?.prefilledPhone || ''); // Numéro de téléphone
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const scrollViewRef = useRef(null);

  // Détecter l'ouverture/fermeture du clavier pour adapter dynamiquement la vue
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const showSub = Keyboard.addListener(showEvent, () => setIsKeyboardVisible(true));
    const hideSub = Keyboard.addListener(hideEvent, () => setIsKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (route?.params?.prefilledPhone) {
      setIdentifier(route.params.prefilledPhone);
    }
  }, [route?.params?.prefilledPhone]);

  // Modale personnalisée Mot de passe oublié
  const [forgotModalVisible, setForgotModalVisible] = useState(false);
  const [forgotId, setForgotId] = useState('');
  const [forgotStep, setForgotStep] = useState(1); // 1 = Numéro, 2 = Code 6 chiffres, 3 = Nouveau mot de passe
  const [forgotCode, setForgotCode] = useState('');
  const [expectedForgotCode, setExpectedForgotCode] = useState('');
  const [forgotCountdown, setForgotCountdown] = useState(300); // 5 minutes
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [forgotLoading, setForgotLoading] = useState(false);
  const forgotOtpRef = useRef(null);

  // Formatter pour le compte à rebours (ex: 4m 59s ou 45s)
  const formatCountdown = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0) {
      return `${mins}m ${secs < 10 ? '0' : ''}${secs}s`;
    }
    return `${secs}s`;
  };

  // Compte à rebours automatique
  useEffect(() => {
    let timer;
    if (forgotModalVisible && forgotStep === 2 && forgotCountdown > 0) {
      timer = setInterval(() => {
        setForgotCountdown((prev) => (prev > 0 ? prev - 1 : 0));
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [forgotModalVisible, forgotStep, forgotCountdown]);

  const handleLogin = async () => {
    const cleanId = identifier.trim();
    if (!cleanId || !password) {
      Alert.alert(t('common.requiredFields'), t('auth.enterPhoneAndPass'));
      return;
    }

    setLoading(true);
    try {
      const result = await loginUser(cleanId, password, selectedCountry.dialCode);

      if (result.success) {
        const role = result.userInfo?.role;
        const cleanDigits = cleanId.replace(/[^0-9]/g, '');
        const isAdmin = 
          role === 'admin' || 
          cleanDigits === '763318157' || 
          cleanId === '763318157' ||
          cleanId.toLowerCase() === 'aeers1997@gmail.com' ||
          cleanId === '763318157@logeetudiant.sn' ||
          cleanId === 'capico767@gmail.com' ||
          cleanId === 'capico115@gmail.com';
        
        // Redirection selon le rôle
        if (isAdmin) {
          navigation.replace('AdminHome');
        } else if (role === 'bailleur') {
          navigation.replace('BailleurHome');
        } else {
          navigation.replace('EtudiantHome');
        }
      } else {
        if (result.errorType === 'NO_ACCOUNT') {
          Alert.alert(
            t('auth.accountNotFound'),
            t('auth.accountNotFoundDesc'),
            [
              { 
                text: t('auth.registerLink'), 
                onPress: () => navigation.navigate('Register', { prefilledPhone: cleanPhoneDigits(cleanId) }) 
              },
              { text: t('common.cancel'), style: "cancel" }
            ]
          );
        } else if (result.errorType === 'NETWORK_ERROR') {
          Alert.alert(
            t('auth.networkError'),
            t('auth.networkErrorDesc')
          );
        } else if (result.errorType === 'WRONG_PASSWORD') {
          Alert.alert(
            t('auth.wrongPassword'),
            t('auth.wrongPasswordDesc'),
            [
              { 
                text: t('auth.forgotPassword'), 
                onPress: () => {
                  setForgotId(cleanPhoneDigits(cleanId));
                  setForgotModalVisible(true);
                } 
              },
              { text: t('common.retry'), style: "cancel" }
            ]
          );
        } else {
          Alert.alert(t('auth.networkError'), t('auth.loginError'));
        }
      }
    } catch (error) {
      console.error("Erreur login :", error);
      Alert.alert(t('common.error'), t('auth.networkErrorDesc'));
    } finally {
      setLoading(false);
    }
  };

  // Étape 1 : Envoi du code par message pour mot de passe oublié
  const handleSendForgotCode = async () => {
    const clean = forgotId.trim();
    if (!clean) {
      Alert.alert(t('common.requiredFields'), t('auth.enterValidPhone'));
      return;
    }

    setForgotLoading(true);
    try {
      // Vérifier si le compte existe avant d'envoyer le code
      const check = await isPhoneAlreadyRegistered(clean, selectedCountry.dialCode);
      if (check.networkError) {
        Alert.alert(t('auth.networkError'), t('auth.networkErrorDesc'));
        setForgotLoading(false);
        return;
      }
      if (!check.registered) {
        setForgotLoading(false);
        Alert.alert(
          t('auth.accountNotFound'),
          t('auth.accountNotFoundDesc'),
          [
            { 
              text: t('auth.registerLink'), 
              onPress: () => {
                setForgotModalVisible(false);
                navigation.navigate('Register', { prefilledPhone: cleanPhoneDigits(clean, selectedCountry.dialCode) });
              } 
            },
            { text: t('common.cancel'), style: "cancel" }
          ]
        );
        return;
      }

      const res = await sendPhoneVerificationCode(clean, 'recuperation', selectedCountry.dialCode);
      if (res.success) {
        setExpectedForgotCode(res.code);
        setForgotCountdown(300); // 5 minutes
        setForgotCode('');
        setForgotStep(2);
        setTimeout(() => forgotOtpRef.current?.focus(), 350);
      } else {
        if (res.errorType === 'NETWORK_ERROR') {
          Alert.alert(t('auth.networkError'), t('auth.networkErrorDesc'));
        } else {
          Alert.alert(t('common.error'), res.error || t('auth.codeInvalid'));
        }
      }
    } catch (error) {
      Alert.alert(t('common.error'), t('auth.networkErrorDesc'));
    } finally {
      setForgotLoading(false);
    }
  };

  const handleResendForgotCode = async () => {
    if (forgotCountdown > 0) return;
    const clean = forgotId.trim();
    setForgotLoading(true);
    try {
      const res = await sendPhoneVerificationCode(clean, 'recuperation', selectedCountry.dialCode);
      if (res.success) {
        setExpectedForgotCode(res.code);
        setForgotCountdown(300); // 5 minutes
      }
    } catch (e) {
      Alert.alert(t('common.error'), t('auth.codeInvalid'));
    } finally {
      setForgotLoading(false);
    }
  };

  // Étape 2 : Vérification stricte du code SMS (sans mélanger avec le mot de passe)
  const handleVerifyForgotCodeOnly = async () => {
    const cleanCode = forgotCode.trim();

    if (cleanCode.length !== 6) {
      Alert.alert(t('auth.codeRequired') || "Code requis", t('auth.incompleteCodeDesc') || "Veuillez saisir les 6 chiffres du code reçu par SMS.");
      return;
    }

    setForgotLoading(true);
    try {
      const verif = await verifyPhoneCode(forgotId, cleanCode, expectedForgotCode, selectedCountry.dialCode);
      if (!verif.success) {
        Alert.alert(t('auth.invalidCode') || "Code incorrect", t('auth.invalidCodeDesc') || "Le code saisi est incorrect ou a expiré. Veuillez vérifier les 6 chiffres saisis.");
        setForgotLoading(false);
        return;
      }

      // Code validé avec succès -> Passage à l'Étape 3 : Création du nouveau mot de passe
      setForgotStep(3);
      setNewPassword('');
      setConfirmPassword('');
    } catch (error) {
      Alert.alert(t('common.error'), t('auth.networkErrorDesc'));
    } finally {
      setForgotLoading(false);
    }
  };

  // Étape 3 : Enregistrement et synchronisation du nouveau mot de passe
  const handleSaveNewPassword = async () => {
    const cleanPass = newPassword.trim();
    const cleanConfirm = confirmPassword.trim();

    if (cleanPass.length < 6) {
      Alert.alert(t('common.error') || "Format requis", t('auth.passwordSixDigits') || "Le mot de passe doit être composé d'exactement 6 chiffres.");
      return;
    }

    if (cleanPass !== cleanConfirm) {
      Alert.alert("Mots de passe non identiques", "La confirmation ne correspond pas au nouveau mot de passe saisi. Veuillez vous assurer que les deux saisies sont identiques.");
      return;
    }

    setForgotLoading(true);
    try {
      const res = await resetPasswordWithPhone(forgotId, cleanPass, selectedCountry.dialCode);
      if (res.success) {
        Alert.alert(
          "Mot de passe mis à jour 🎉",
          "Votre nouveau mot de passe a été enregistré avec succès ! Vous pouvez vous connecter dès maintenant.",
          [
            {
              text: "Se connecter",
              onPress: () => {
                setIdentifier(forgotId);
                setPassword(cleanPass);
                setForgotModalVisible(false);
                setForgotStep(1);
                setForgotCode('');
                setNewPassword('');
                setConfirmPassword('');
                setForgotId('');
              }
            }
          ]
        );
      } else {
        if (res.errorType === 'NO_ACCOUNT') {
          Alert.alert(
            t('auth.accountNotFound') || "Compte introuvable",
            res.error || "Aucun compte n'est associé à ce numéro de téléphone. Souhaitez-vous créer un compte ?",
            [
              {
                text: t('auth.registerLink') || "Créer un compte",
                onPress: () => {
                  setForgotModalVisible(false);
                  navigation.navigate('Register', { prefilledPhone: cleanPhoneDigits(forgotId, selectedCountry.dialCode) });
                }
              },
              { text: t('common.cancel') || "Annuler", style: "cancel" }
            ]
          );
        } else {
          Alert.alert(t('common.error'), res.error || t('auth.loginError'));
        }
      }
    } catch (error) {
      Alert.alert(t('common.error'), t('auth.networkErrorDesc'));
    } finally {
      setForgotLoading(false);
    }
  };

  const openForgotModal = () => {
    setForgotId(identifier.trim());
    setForgotStep(1);
    setForgotCode('');
    setNewPassword('');
    setConfirmPassword('');
    setForgotModalVisible(true);
  };

  return (
    <KeyboardAvoidingView 
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'} 
      style={{ flex: 1 }}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
    >
      <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
        <ScrollView 
          ref={scrollViewRef}
          contentContainerStyle={[
            styles.container,
            isKeyboardVisible && styles.containerKeyboardOpen
          ]} 
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
        >
          {/* SÉLECTEUR DE LANGUE DISCRET (FR / EN) */}
          <View style={styles.topLangRow}>
            <View style={{ flex: 1 }} />
            <LanguagePill />
          </View>

          {/* LOGO PARFAITEMENT DÉTOURÉ & ADAPTÉ AU CLAVIER */}
          <View style={[styles.logoWrapper, isKeyboardVisible && styles.logoWrapperCompact]}>
            <Image 
              source={require('../../assets/logo.png')} 
              style={[styles.logo, isKeyboardVisible && styles.logoCompact]} 
              resizeMode="contain" 
            />
          </View>

          <Text style={[styles.title, isKeyboardVisible && styles.titleCompact]}>{t('auth.loginTitle')}</Text>
          <Text style={[styles.subtitle, isKeyboardVisible && styles.subtitleCompact]}>{t('auth.loginSubtitle')}</Text>

          {/* CHAMP NUMÉRO DE TÉLÉPHONE AVEC SÉLECTEUR DE PAYS AFRICAIN */}
          <View style={styles.inputContainer}>
            <CountryPickerButton
              selectedCountry={selectedCountry}
              onPress={() => setCountryModalVisible(true)}
            />
            <TextInput
              style={styles.inputField}
              placeholder={selectedCountry.samplePhone || t('auth.phonePlaceholder')}
              placeholderTextColor="#94A3B8"
              value={identifier}
              onChangeText={setIdentifier}
              keyboardType="numeric"
              maxLength={selectedCountry.phoneLength || 10}
              onFocus={() => {
                setTimeout(() => {
                  scrollViewRef.current?.scrollTo({ y: 0, animated: true });
                }, 100);
              }}
            />
          </View>

          {/* CHAMP MOT DE PASSE AVEC ŒIL */}
          <View style={styles.inputContainer}>
            <Ionicons name="lock-closed-outline" size={20} color="#003880" style={styles.inputIcon} />
            <TextInput
              style={styles.inputField}
              placeholder={t('auth.passwordPlaceholder')}
              placeholderTextColor="#94A3B8"
              value={password}
              onChangeText={setPassword}
              secureTextEntry={!showPassword}
              keyboardType="numeric"
              maxLength={6}
              onFocus={() => {
                setTimeout(() => {
                  scrollViewRef.current?.scrollTo({ y: 70, animated: true });
                }, 120);
              }}
            />
            <TouchableOpacity 
              onPress={() => setShowPassword(!showPassword)} 
              style={styles.eyeIcon}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Ionicons 
                name={showPassword ? "eye-off-outline" : "eye-outline"} 
                size={22} 
                color="#64748B" 
              />
            </TouchableOpacity>
          </View>

          {/* LIEN MOT DE PASSE OUBLIÉ */}
          <TouchableOpacity 
            onPress={openForgotModal} 
            style={styles.forgotPasswordContainer}
          >
            <Text style={styles.forgotPasswordText}>{t('auth.forgotPassword')}</Text>
          </TouchableOpacity>

          {/* BOUTON SE CONNECTER (BLEU ROYAL HARMONISÉ) */}
          <TouchableOpacity 
            style={styles.button} 
            onPress={handleLogin} 
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <View style={styles.buttonContent}>
                <Text style={styles.buttonText}>{t('auth.loginButton')}</Text>
                <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 6 }} />
              </View>
            )}
          </TouchableOpacity>
          
          {/* LIEN VERS L'INSCRIPTION */}
          <View style={styles.registerLinkRow}>
            <Text style={styles.registerPromptText}>{t('auth.noAccount')}</Text>
            <TouchableOpacity onPress={() => navigation.navigate('Register')}>
              <Text style={styles.registerLinkText}>{t('auth.registerLink')}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </TouchableWithoutFeedback>

      {/* MODALE RÉCUPÉRATION DE MOT DE PASSE ULTRA-PROFESSIONNELLE */}
      <Modal 
        visible={forgotModalVisible} 
        animationType="slide" 
        transparent={true}
        onRequestClose={() => setForgotModalVisible(false)}
      >
        <KeyboardAvoidingView 
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'} 
          style={styles.modalOverlay}
          keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 20}
        >
          <TouchableOpacity 
            style={styles.modalBackdropDismiss} 
            activeOpacity={1} 
            onPress={Keyboard.dismiss} 
          />
          <View style={[styles.modalCard, isKeyboardVisible && styles.modalCardWithKeyboard]}>
            <ScrollView 
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: isKeyboardVisible ? 36 : 10 }}
              bounces={false}
            >
              <View style={styles.modalBar} />
            
            <View style={styles.modalTopRow}>
              <View style={styles.modalBadgeCircle}>
                <Ionicons 
                  name={forgotStep === 1 ? "key" : forgotStep === 2 ? "shield-checkmark" : "lock-closed"} 
                  size={26} 
                  color="#003880" 
                />
              </View>
              <TouchableOpacity 
                style={styles.modalCloseTopRight} 
                onPress={() => setForgotModalVisible(false)}
                hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
              >
                <Ionicons name="close" size={22} color="#64748B" />
              </TouchableOpacity>
            </View>

            <Text style={styles.modalTitleCentered}>
              {forgotStep === 1 
                ? "Mot de passe oublié" 
                : forgotStep === 2 
                  ? "Vérification du code" 
                  : "Nouveau mot de passe"}
            </Text>
            
            {/* ÉTAPE 1 : SAISIE DU NUMÉRO DE TÉLÉPHONE */}
            {forgotStep === 1 && (
              <>
                <Text style={styles.modalDescCentered}>
                  Saisissez votre numéro de téléphone pour recevoir votre code de réinitialisation.
                </Text>

                <View style={[styles.inputContainer, { marginTop: 8 }]}>
                  <CountryPickerButton
                    selectedCountry={selectedCountry}
                    onPress={() => setCountryModalVisible(true)}
                  />
                  <TextInput
                    style={styles.inputField}
                    placeholder={selectedCountry.samplePhone || "Numéro de téléphone"}
                    placeholderTextColor="#94A3B8"
                    value={forgotId}
                    onChangeText={setForgotId}
                    autoCapitalize="none"
                    keyboardType="numeric"
                    maxLength={selectedCountry.phoneLength || 10}
                  />
                </View>

                <TouchableOpacity 
                  style={[
                    styles.modalConfirmBtn,
                    forgotId.trim().length >= (selectedCountry.phoneLength ? selectedCountry.phoneLength - 1 : 8) ? styles.modalConfirmBtnActive : styles.modalConfirmBtnDisabled
                  ]} 
                  onPress={handleSendForgotCode}
                  disabled={forgotLoading || forgotId.trim().length < (selectedCountry.phoneLength ? selectedCountry.phoneLength - 1 : 8)}
                  activeOpacity={0.85}
                >
                  {forgotLoading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={styles.modalConfirmBtnText}>Recevoir le code</Text>
                      <Ionicons name="arrow-forward" size={18} color="#fff" style={{ marginLeft: 6 }} />
                    </View>
                  )}
                </TouchableOpacity>

                <TouchableOpacity 
                  style={styles.modalCancelLink} 
                  onPress={() => setForgotModalVisible(false)}
                >
                  <Text style={styles.modalCancelLinkText}>Annuler</Text>
                </TouchableOpacity>
              </>
            )}

            {/* ÉTAPE 2 : VÉRIFICATION STRICTE DU CODE SMS (SANS MOT DE PASSE) */}
            {forgotStep === 2 && (
              <>
                <Text style={styles.modalDescCentered}>
                  Saisissez le code à 6 chiffres envoyé au{'\n'}
                  <Text style={styles.phoneHighlight}>{selectedCountry.dialCode} {forgotId}</Text>
                </Text>

                {/* 6 CELLULES DU CODE PIN OTP ULTRA-PROFESSIONNEL */}
                <View style={styles.otpContainer}>
                  <TextInput
                    ref={forgotOtpRef}
                    value={forgotCode}
                    onChangeText={(txt) => {
                      const clean = txt.replace(/[^0-9]/g, '').slice(0, 6);
                      setForgotCode(clean);
                    }}
                    keyboardType="number-pad"
                    maxLength={6}
                    style={styles.hiddenInput}
                    autoFocus={true}
                    caretHidden={true}
                  />
                  <View style={styles.otpCellsRow} pointerEvents="none">
                    {[0, 1, 2, 3, 4, 5].map((i) => {
                      const char = forgotCode[i] || '';
                      const isCurrent = forgotCode.length === i;
                      const isFilled = char !== '';
                      return (
                        <View 
                          key={i} 
                          style={[
                            styles.otpCell,
                            isCurrent && styles.otpCellActive,
                            isFilled && styles.otpCellFilled
                          ]}
                        >
                          <Text style={styles.otpCellText}>{char}</Text>
                        </View>
                      );
                    })}
                  </View>
                </View>

                {/* COMPTE À REBOURS RENVOI (5 MINUTES) */}
                <View style={styles.resendRow}>
                  {forgotCountdown > 0 ? (
                    <Text style={styles.countdownText}>
                      Renvoyer le code dans <Text style={styles.countdownNumber}>{formatCountdown(forgotCountdown)}</Text>
                    </Text>
                  ) : (
                    <TouchableOpacity 
                      onPress={handleResendForgotCode}
                      disabled={forgotLoading}
                      activeOpacity={0.7}
                    >
                      <Text style={styles.resendActiveText}>
                        {forgotLoading ? "Envoi..." : "Renvoyer un nouveau code"}
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>

                {/* BOUTON VÉRIFIER LE CODE */}
                <TouchableOpacity 
                  style={[
                    styles.modalConfirmBtn,
                    forgotCode.length === 6 ? styles.modalConfirmBtnActive : styles.modalConfirmBtnDisabled
                  ]} 
                  onPress={handleVerifyForgotCodeOnly}
                  disabled={forgotLoading || forgotCode.length !== 6}
                  activeOpacity={0.85}
                >
                  {forgotLoading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={styles.modalConfirmBtnText}>Vérifier le code</Text>
                      <Ionicons name="checkmark-circle-outline" size={18} color="#fff" style={{ marginLeft: 6 }} />
                    </View>
                  )}
                </TouchableOpacity>

                <TouchableOpacity 
                  style={styles.modalCancelLink} 
                  onPress={() => setForgotStep(1)}
                >
                  <Text style={styles.modalCancelLinkText}>Changer de numéro de téléphone</Text>
                </TouchableOpacity>
              </>
            )}

            {/* ÉTAPE 3 : DÉFINITION ET CONFIRMATION DU NOUVEAU MOT DE PASSE */}
            {forgotStep === 3 && (
              <>
                <Text style={styles.modalDescCentered}>
                  Créez votre nouveau mot de passe à 6 chiffres pour sécuriser votre compte.
                </Text>

                {/* CHAMP 1 : NOUVEAU MOT DE PASSE */}
                <View style={[styles.inputContainer, { marginTop: 8 }]}>
                  <Ionicons name="lock-closed-outline" size={20} color="#003880" style={styles.inputIcon} />
                  <TextInput
                    style={styles.inputField}
                    placeholder="Nouveau mot de passe (6 chiffres)"
                    placeholderTextColor="#94A3B8"
                    value={newPassword}
                    onChangeText={setNewPassword}
                    secureTextEntry={!showNewPassword}
                    keyboardType="numeric"
                    maxLength={6}
                  />
                  <TouchableOpacity 
                    onPress={() => setShowNewPassword(!showNewPassword)}
                    style={styles.eyeIcon}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons 
                      name={showNewPassword ? "eye-off-outline" : "eye-outline"} 
                      size={20} 
                      color="#64748B" 
                    />
                  </TouchableOpacity>
                </View>

                {/* CHAMP 2 : CONFIRMATION DU NOUVEAU MOT DE PASSE */}
                <View style={[styles.inputContainer, { marginTop: 10 }]}>
                  <Ionicons name="shield-checkmark-outline" size={20} color="#003880" style={styles.inputIcon} />
                  <TextInput
                    style={styles.inputField}
                    placeholder="Confirmer le mot de passe (6 chiffres)"
                    placeholderTextColor="#94A3B8"
                    value={confirmPassword}
                    onChangeText={setConfirmPassword}
                    secureTextEntry={!showConfirmPassword}
                    keyboardType="numeric"
                    maxLength={6}
                  />
                  <TouchableOpacity 
                    onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                    style={styles.eyeIcon}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                  >
                    <Ionicons 
                      name={showConfirmPassword ? "eye-off-outline" : "eye-outline"} 
                      size={20} 
                      color="#64748B" 
                    />
                  </TouchableOpacity>
                </View>

                {/* BOUTON ENREGISTRER LE NOUVEAU MOT DE PASSE */}
                <TouchableOpacity 
                  style={[
                    styles.modalConfirmBtn,
                    (newPassword.length === 6 && confirmPassword.length === 6) ? styles.modalConfirmBtnActive : styles.modalConfirmBtnDisabled
                  ]} 
                  onPress={handleSaveNewPassword}
                  disabled={forgotLoading || newPassword.length !== 6 || confirmPassword.length !== 6}
                  activeOpacity={0.85}
                >
                  {forgotLoading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                      <Text style={styles.modalConfirmBtnText}>Valider mon nouveau mot de passe</Text>
                      <Ionicons name="checkmark-circle" size={18} color="#fff" style={{ marginLeft: 6 }} />
                    </View>
                  )}
                </TouchableOpacity>

                <TouchableOpacity 
                  style={styles.modalCancelLink} 
                  onPress={() => setForgotStep(2)}
                >
                  <Text style={styles.modalCancelLinkText}>Retour à la saisie du code</Text>
                </TouchableOpacity>
              </>
            )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* SÉLECTEUR DE PAYS AFRICAINS */}
      <CountryPickerModal
        visible={countryModalVisible}
        onClose={() => setCountryModalVisible(false)}
        onSelectCountry={(country) => {
          setSelectedCountry(country);
          setIdentifier('');
        }}
        selectedCountry={selectedCountry}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  topLangRow: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginBottom: 8,
    paddingHorizontal: 4,
  },
  container: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 40,
    backgroundColor: '#F8FAFC',
    flexGrow: 1,
    justifyContent: 'center',
  },
  containerKeyboardOpen: {
    justifyContent: 'flex-start',
    paddingTop: 12,
    paddingBottom: 220, // Espace généreux pour faire défiler bien au-dessus du clavier
  },
  logoWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    backgroundColor: 'transparent',
  },
  logoWrapperCompact: {
    marginBottom: 8,
  },
  logo: {
    width: 140,
    height: 120,
  },
  logoCompact: {
    width: 70,
    height: 55,
  },
  title: {
    fontSize: 26,
    fontWeight: '800',
    color: '#003880', // Bleu officiel de l'application
    marginBottom: 4,
    textAlign: 'center',
  },
  titleCompact: {
    fontSize: 22,
    marginBottom: 2,
  },
  subtitle: {
    fontSize: 13,
    color: '#E8A008', // Ocre doré officiel du logo
    fontWeight: '700',
    marginBottom: 24,
    textAlign: 'center',
  },
  subtitleCompact: {
    marginBottom: 14,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    borderRadius: 12,
    marginBottom: 14,
    paddingHorizontal: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.03,
    shadowRadius: 2,
    elevation: 1,
  },
  inputIcon: {
    marginRight: 10,
  },
  inputField: {
    flex: 1,
    paddingVertical: 13,
    fontSize: 15,
    color: '#1E293B',
  },
  eyeIcon: {
    padding: 6,
  },
  forgotPasswordContainer: {
    alignItems: 'flex-end',
    marginBottom: 18,
    marginTop: 2,
  },
  forgotPasswordText: {
    color: '#003880',
    fontSize: 13,
    fontWeight: '600',
  },
  button: {
    backgroundColor: '#003880',
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    shadowColor: '#003880',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  buttonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  registerLinkRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 24,
  },
  registerPromptText: {
    color: '#64748B',
    fontSize: 14,
  },
  registerLinkText: {
    color: '#E8A008', // Ocre doré officiel du logo
    fontSize: 14,
    fontWeight: '800',
  },

  /* Modale Récupération Ultra-Professionnelle */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
    justifyContent: 'flex-end',
  },
  modalBackdropDismiss: {
    flex: 1,
    width: '100%',
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 40 : 26,
    maxHeight: '90%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 12,
  },
  modalCardWithKeyboard: {
    maxHeight: '85%',
  },
  modalBar: {
    width: 36,
    height: 4,
    backgroundColor: '#CBD5E1',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 12,
  },
  modalTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 12,
  },
  modalBadgeCircle: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#EFF6FF',
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: '#BFDBFE',
  },
  modalCloseTopRight: {
    position: 'absolute',
    right: 0,
    top: 4,
    padding: 6,
  },
  modalTitleCentered: {
    fontSize: 20,
    fontWeight: '800',
    color: '#0F172A',
    textAlign: 'center',
    marginBottom: 6,
  },
  modalDescCentered: {
    fontSize: 13,
    color: '#64748B',
    lineHeight: 19,
    textAlign: 'center',
    marginBottom: 8,
  },
  phoneHighlight: {
    fontWeight: '800',
    color: '#003880',
    fontSize: 14,
  },

  /* 6 Cellules OTP Pin */
  otpContainer: {
    position: 'relative',
    height: 58,
    justifyContent: 'center',
    marginVertical: 14,
    paddingHorizontal: 4,
  },
  otpCellsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: '100%',
    height: 58,
    opacity: 0.01,
    zIndex: 10,
    color: 'transparent',
  },
  otpCell: {
    width: 46,
    height: 54,
    borderRadius: 12,
    backgroundColor: '#F8FAFC',
    borderWidth: 1.5,
    borderColor: '#E2E8F0',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 2,
    elevation: 1,
  },
  otpCellActive: {
    borderColor: '#003880',
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    shadowColor: '#003880',
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  otpCellFilled: {
    borderColor: '#003880',
    backgroundColor: '#F0F7FF',
  },
  otpCellText: {
    fontSize: 22,
    fontWeight: '800',
    color: '#003880',
  },

  /* Code démo */
  demoCodePill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
    alignSelf: 'center',
    marginBottom: 8,
  },
  demoCodeText: {
    fontSize: 12,
    color: '#92400E',
    fontWeight: '600',
  },
  demoCodeBold: {
    fontWeight: '800',
    color: '#B45309',
    fontSize: 13,
  },

  /* Compte à rebours renvoi */
  resendRow: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    marginTop: 4,
  },
  countdownText: {
    fontSize: 13,
    color: '#94A3B8',
    fontWeight: '500',
  },
  countdownNumber: {
    color: '#003880',
    fontWeight: '700',
  },
  resendActiveText: {
    fontSize: 13,
    color: '#E8A008',
    fontWeight: '800',
  },

  /* Bouton confirmation */
  modalConfirmBtn: {
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  modalConfirmBtnActive: {
    backgroundColor: '#003880',
    shadowColor: '#003880',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 5,
    elevation: 3,
  },
  modalConfirmBtnDisabled: {
    backgroundColor: '#CBD5E1',
  },
  modalConfirmBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  modalCancelLink: {
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  modalCancelLinkText: {
    color: '#64748B',
    fontSize: 13,
    fontWeight: '600',
  },
});
