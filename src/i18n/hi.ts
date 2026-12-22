/**
 * Hindi translations, keyed by the English text used in the app.
 * A text without an entry is shown in English, so the app never shows a blank or a key.
 */
export const HI: Record<string, string> = {
  // Tabs
  'Home': 'होम', 'Invoices': 'बिल', 'Customers': 'ग्राहक', 'Products': 'उत्पाद', 'More': 'और',
  // More hub
  'Money': 'पैसा', 'Operations': 'संचालन', 'Reports & data': 'रिपोर्ट और डेटा',
  'Payments': 'भुगतान', 'Money received from customers': 'ग्राहकों से मिला पैसा',
  'Customer ledger': 'ग्राहक खाता', 'Balance and history per customer': 'हर ग्राहक का बकाया और इतिहास',
  'Purchases': 'खरीद', 'Supplier bills you have entered': 'आपके दर्ज किए सप्लायर बिल',
  'Money to pay': 'चुकाने का पैसा', 'Everything due: bills, transport, wages': 'सब देय: बिल, ढुलाई, मज़दूरी',
  'Payables': 'देनदारी', 'What you owe suppliers': 'सप्लायरों को देना है',
  'Suppliers': 'सप्लायर', 'Your supplier list': 'आपकी सप्लायर सूची',
  'Expenses': 'खर्चे', 'Day-to-day business costs': 'रोज़ के व्यापार खर्च',
  'Inventory': 'स्टॉक', 'Day-wise stock of bricks and materials': 'ईंट और माल का रोज़ का स्टॉक',
  'Brick costing': 'ईंट की लागत', 'What one brick costs and what you earn': 'एक ईंट की लागत और आपकी कमाई',
  'Maintenance': 'मरम्मत', 'Repairs, spares and engineer visits': 'मरम्मत, पुर्ज़े और इंजीनियर की विज़िट',
  'Electricity & bills': 'बिजली और बिल', 'Bills, due dates and daily burn': 'बिल, देय तारीख और रोज़ का खर्च',
  'Transport': 'ढुलाई', 'Vehicles, trips and freight payments': 'गाड़ियाँ, फेरे और भाड़े का भुगतान',
  'Labour & production': 'मज़दूर और उत्पादन', 'Crews, daily work and wages': 'टीमें, रोज़ का काम और मज़दूरी',
  'GST summary': 'जीएसटी सारांश', 'Tax collected, paid and payable': 'वसूला, चुकाया और देय कर',
  'GSTR-1 export': 'GSTR-1 एक्सपोर्ट', 'Monthly sales return file for your accountant': 'अकाउंटेंट के लिए मासिक बिक्री रिटर्न फ़ाइल',
  'Reports': 'रिपोर्ट', 'Sales and purchase reports': 'बिक्री और खरीद रिपोर्ट',
  'Export center': 'एक्सपोर्ट सेंटर', 'PDF and Excel, share on WhatsApp': 'PDF और Excel, WhatsApp पर भेजें',
  'Settings': 'सेटिंग्स', 'Account, business, preferences and backup': 'खाता, व्यापार, पसंद और बैकअप',
  // Settings hub
  'Your account': 'आपका खाता', 'Business': 'व्यापार', 'Preferences': 'पसंद',
  'Business profile': 'व्यापार प्रोफ़ाइल', 'Name, GSTIN, bank details, logo': 'नाम, GSTIN, बैंक विवरण, लोगो',
  'Invoice numbering': 'बिल नंबर', 'Start number, prefix and series letter': 'शुरुआती नंबर, प्रीफ़िक्स और सीरीज़ अक्षर',
  'Defaults, inventory and labour': 'डिफ़ॉल्ट, स्टॉक और मज़दूर', 'Language': 'भाषा',
  'Your data': 'आपका डेटा', 'Sync & backup': 'सिंक और बैकअप', 'Everything is backed up': 'सब कुछ बैकअप है',
  'Sign out': 'साइन आउट', 'Sign out?': 'साइन आउट करें?', 'Cancel': 'रद्द करें',
  // Preferences
  'Labour': 'मज़दूर', 'Production defaults': 'उत्पादन डिफ़ॉल्ट', 'Save': 'सेव करें', 'Saved': 'सेव हो गया',
  'Inventory sync on new invoices': 'नए बिल पर स्टॉक सिंक',
  'Take stock out automatically when a new invoice is issued. You can still change it on each invoice.': 'नया बिल जारी होने पर स्टॉक अपने आप घटे। हर बिल पर इसे बदल सकते हैं।',
  'Transport moves stock': 'ढुलाई से स्टॉक बदले',
  'Production adds to stock': 'उत्पादन से स्टॉक बढ़े',
  'Allow negative stock': 'स्टॉक से ज़्यादा बेचने दें',
  'Individual labour attendance': 'मज़दूर की अलग हाज़िरी',
  'Hourly production tracking': 'घंटे के हिसाब से उत्पादन',
  'Shift-wise production tracking': 'शिफ़्ट के हिसाब से उत्पादन',
  'English': 'English', 'हिन्दी': 'हिन्दी',
  'The app language. Some screens are still shown in English.': 'ऐप की भाषा। कुछ स्क्रीन अभी अंग्रेज़ी में दिखती हैं।',
  // Invoices list
  'Search invoices': 'बिल खोजें', 'All': 'सभी', 'Drafts': 'ड्राफ़्ट', 'Unpaid': 'बाकी', 'Partial': 'आंशिक', 'Paid': 'चुकता',
  'Overdue': 'देय तारीख निकली', 'Cancelled': 'रद्द', 'All years': 'सभी वर्ष', 'New invoice': 'नया बिल',
  'No invoices yet': 'अभी कोई बिल नहीं', 'No matching invoices': 'कोई बिल नहीं मिला',
  'Date': 'तारीख', 'Number': 'नंबर', 'Customer': 'ग्राहक', 'Amount': 'रकम', 'Status': 'स्थिति',
  'Edit invoice (returns, corrections)': 'बिल सुधारें (वापसी, गलती)',
  'Save changes': 'बदलाव सेव करें',
};

Object.assign(HI, {
  'Defaults': 'डिफ़ॉल्ट', 'Next number': 'अगला नंबर', 'On': 'चालू', 'Off': 'बंद', 'Inventory': 'स्टॉक',
});

Object.assign(HI, { 'Sort': 'क्रम', 'Show archived': 'संग्रहित दिखाएँ' });

Object.assign(HI, {
  'Logo size': 'लोगो का आकार', 'Signature size': 'हस्ताक्षर का आकार',
  'Changes are saved automatically and used on every bill.': 'बदलाव अपने आप सेव होते हैं और हर बिल पर लागू होते हैं।',
});
