package qrisfee

const RegularMDRBasisPoints int64 = 70

// Calculate returns the provider fee and tenant net amount. Integer IDR is
// rounded half-up so every service uses the same accounting rule.
func Calculate(gross, rateBasisPoints int64) (providerFee, net int64) {
	if gross <= 0 || rateBasisPoints <= 0 {
		if gross < 0 {
			return 0, 0
		}
		return 0, gross
	}
	providerFee = (gross*rateBasisPoints + 5000) / 10000
	if providerFee > gross {
		providerFee = gross
	}
	return providerFee, gross - providerFee
}
