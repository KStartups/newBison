const puppeteer = require('puppeteer-core');
const {setTimeout} = require("node:timers/promises");
const { execSync } = require('node:child_process');
const csvParser = require('csv-parser')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')

// Function to load AdsPower API URL from config file
function loadAdsPowerAPI() {
    try {
        let apiFilePath;
        const platform = os.platform();
        
        // Build platform-specific path to AdsPower config
        if (platform === 'win32') {
            // Windows: %APPDATA%/adspower_global/cwd_global/source/local_api
            apiFilePath = path.join(os.homedir(), 'AppData', 'Roaming', 'adspower_global', 'cwd_global', 'source', 'local_api');
        } else if (platform === 'darwin') {
            // macOS: ~/Library/Application Support/adspower_global/cwd_global/source/local_api
            apiFilePath = path.join(os.homedir(), 'Library', 'Application Support', 'adspower_global', 'cwd_global', 'source', 'local_api');
        } else {
            // Linux and others: ~/.config/adspower_global/cwd_global/source/local_api
            apiFilePath = path.join(os.homedir(), '.config', 'adspower_global', 'cwd_global', 'source', 'local_api');
        }
        
        console.log(`Looking for AdsPower API config at: ${apiFilePath}`);
        
        if (fs.existsSync(apiFilePath)) {
            const apiContent = fs.readFileSync(apiFilePath, 'utf8').trim();
            if (apiContent) {
                console.log(`Loaded AdsPower API URL: ${apiContent}`);
                return apiContent;
            }
        }
        console.log('AdsPower API file not found, using default URL');
        return 'http://local.adspower.net:50325';
    } catch (error) {
        console.log(`Error loading AdsPower API URL: ${error.message}`);
        return 'http://local.adspower.net:50325';
    }
}

// Get Profile ID, CSV file path, sequencer domain, email, password, and universal inbox password from command line arguments
const profileId = process.argv[2];
const csvFile = process.argv[3];
const sequencerDomain = process.argv[4]; // Domain for sequencer (e.g., send.slicey.ai, send.salesvalor.com)
const sequencerEmail = process.argv[5]; // Email for re-login to sequencer
const sequencerPassword = process.argv[6]; // Password for re-login to sequencer
const universalInboxPassword = process.argv[7]; // Universal password for all email accounts

if (!profileId || !csvFile || !sequencerDomain || !sequencerEmail || !sequencerPassword || !universalInboxPassword) {
    console.error('Usage: node script.js <profileId> <csvFilePath> <sequencerDomain> <sequencerEmail> <sequencerPassword> <universalInboxPassword>');
    console.error('Example: node script.js 12345 accounts.csv send.slicey.ai user@example.com mypassword123 UniversalPass123');
    process.exit(1);
}

// Load AdsPower API URL
const ADSPOWER_API_URL = loadAdsPowerAPI();

// ActionHero starting URL - now dynamic based on sequencer domain
const START_URL = `https://${sequencerDomain}/sender-email-connect/microsoft`;


// Domain-specific log files
const SUCCESS_LOG_FILE = `./successful_accounts_${sequencerDomain.replace(/\./g, '_')}.json`;
const FAILED_LOG_FILE = `./failed_accounts_${sequencerDomain.replace(/\./g, '_')}.json`;

// Function to load successful accounts from domain-specific log file
function loadSuccessfulAccounts() {
    try {
        if (fs.existsSync(SUCCESS_LOG_FILE)) {
            const data = fs.readFileSync(SUCCESS_LOG_FILE, 'utf8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.log('Error reading successful accounts log:', error.message);
    }
    return {}; // Return empty object if file doesn't exist or error occurs
}

// Function to save successful account to domain-specific log file
function saveSuccessfulAccount(email) {
    try {
        const successfulAccounts = loadSuccessfulAccounts();
        successfulAccounts[email] = {
            processed: true,
            timestamp: new Date().toISOString(),
            domain: sequencerDomain
        };
        fs.writeFileSync(SUCCESS_LOG_FILE, JSON.stringify(successfulAccounts, null, 2));
        console.log(`Saved ${email} to successful accounts log for ${sequencerDomain}.`);
    } catch (error) {
        console.log(`Error saving successful account ${email}:`, error.message);
    }
}

// Function to load failed accounts from domain-specific log file
function loadFailedAccounts() {
    try {
        if (fs.existsSync(FAILED_LOG_FILE)) {
            const data = fs.readFileSync(FAILED_LOG_FILE, 'utf8');
            return JSON.parse(data);
        }
    } catch (error) {
        console.log('Error reading failed accounts log:', error.message);
    }
    return {};
}

// Function to save failed account to domain-specific log file
function saveFailedAccount(email, errorMessage) {
    try {
        const failedAccounts = loadFailedAccounts();
        failedAccounts[email] = {
            failed: true,
            timestamp: new Date().toISOString(),
            domain: sequencerDomain,
            error: errorMessage
        };
        fs.writeFileSync(FAILED_LOG_FILE, JSON.stringify(failedAccounts, null, 2));
        console.log(`Saved ${email} to failed accounts log for ${sequencerDomain}.`);
    } catch (error) {
        console.log(`Error saving failed account ${email}:`, error.message);
    }
}

// Function to detect if we're on login page and handle re-login
async function handleSequencerReLogin(page) {
    try {
        const currentUrl = page.url();
        console.log(`Current URL: ${currentUrl}`);
        
        // Check if we're on the login page
        if (currentUrl.includes('/login')) {
            console.log('Detected auto-logout - attempting to re-login to sequencer...');
            
            // Fill in email
            console.log(`Filling sequencer email: ${sequencerEmail}`);
            await page.waitForSelector('input[type="email"]', { timeout: 10000 });
            await page.click('input[type="email"]', { clickCount: 3 }); // Triple-click to select all
            await page.keyboard.press('Delete'); // Clear existing text
            await page.type('input[type="email"]', sequencerEmail);
            
            // Fill in password
            console.log('Filling sequencer password...');
            await page.waitForSelector('input[type="password"]', { timeout: 5000 });
            await page.click('input[type="password"]', { clickCount: 3 }); // Triple-click to select all
            await page.keyboard.press('Delete'); // Clear existing text
            await page.type('input[type="password"]', sequencerPassword);
            
            // Submit the form (look for submit button or form submission)
            try {
                // Try to find and click submit button using multiple strategies
                let submitClicked = false;
                
                // Strategy 1: Look for input submit buttons
                const submitInput = await page.$('input[type="submit"]');
                if (submitInput) {
                    await submitInput.click();
                    console.log('Clicked input submit button for re-login');
                    submitClicked = true;
                } else {
                    // Strategy 2: Look for button submit buttons
                    const submitButton = await page.$('button[type="submit"]');
                    if (submitButton) {
                        await submitButton.click();
                        console.log('Clicked button submit for re-login');
                        submitClicked = true;
                    } else {
                        // Strategy 3: Look for buttons with login-related text
                        const loginButton = await page.evaluate(() => {
                            const buttons = Array.from(document.querySelectorAll('button'));
                            const loginTexts = ['sign in', 'login', 'log in', 'submit', 'continue'];
                            for (const button of buttons) {
                                const text = button.textContent.toLowerCase().trim();
                                if (loginTexts.some(loginText => text.includes(loginText))) {
                                    button.click();
                                    return text;
                                }
                            }
                            return null;
                        });
                        
                        if (loginButton) {
                            console.log(`Clicked button with text "${loginButton}" for re-login`);
                            submitClicked = true;
                        }
                    }
                }
                
                // If no button found, try pressing Enter
                if (!submitClicked) {
                    await page.keyboard.press('Enter');
                    console.log('Pressed Enter to submit login form');
                }
            } catch (submitError) {
                console.log('Error during submit, trying Enter key:', submitError.message);
                await page.keyboard.press('Enter');
            }
            
            // Wait for successful login (redirect away from login page)
            await page.waitForFunction(() => !window.location.href.includes('/login'), { timeout: 15000 });
            console.log('Successfully re-logged into sequencer');
            
            // Small delay to ensure page is fully loaded
            await setTimeout(2000);
            
            return true; // Indicate successful re-login
        }
        
        return false; // Not on login page, no re-login needed
    } catch (error) {
        console.error(`Error during sequencer re-login: ${error.message}`);
        throw error; // Re-throw to handle in calling function
    }
}

// Function to process a single account
async function processAccount(browser, account) {
    const { email, password, displayName } = account;
    let page; // Declare page variable here to access it in catch block
    console.log(`Processing account: ${email} (Name: ${displayName})`);

    try {
        page = await browser.newPage();

        // 1. Navigate to ActionHero Page
        console.log(`Navigating to ${START_URL}...`);
        await page.goto(START_URL, { waitUntil: 'domcontentloaded' });
        console.log('Navigation to ActionHero complete.');

        // Check if we got redirected to login page (auto-logout detection)
        const reLoginNeeded = await handleSequencerReLogin(page);
        if (reLoginNeeded) {
            console.log('Re-login completed, continuing with account processing...');
            // Navigate back to the original URL after successful re-login
            await page.goto(START_URL, { waitUntil: 'domcontentloaded' });
            console.log('Navigated back to ActionHero after re-login.');
        }

        // 2. Fill Name and Email
        console.log('Filling name and email...');
        await page.waitForSelector('input[name="name"]', { timeout: 10000 });
        await page.type('input[name="name"]', displayName);

        await page.waitForSelector('input[name="email"]', { timeout: 5000 });
        await page.type('input[name="email"]', email);
        console.log('Name and email filled.');

        // 3. Click "Sign in with Microsoft"
        console.log('Clicking "Sign in with Microsoft"...');
        
        // Start waiting for navigation BEFORE the click action
        const navigationPromiseMicrosoft = page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 60000 });
        
        // Search for button by text content instead of hardcoded XPath
        const clicked = await page.evaluate(() => {
            // Look for any clickable element containing "Sign in with Microsoft" text
            const elements = Array.from(document.querySelectorAll('a, button, [wire\\:click], [onclick]'));
            
            for (const element of elements) {
                const textContent = element.textContent || element.innerText || '';
                if (textContent.toLowerCase().includes('sign in with microsoft')) {
                    console.log('Found Microsoft sign-in element:', element.tagName, element.className);
                    element.scrollIntoView();
                    element.click();
                    return true;
                }
            }
            
            // Fallback: look in nested divs that might contain the text
            const allDivs = Array.from(document.querySelectorAll('div'));
            for (const div of allDivs) {
                const textContent = div.textContent || div.innerText || '';
                if (textContent.toLowerCase().includes('sign in with microsoft')) {
                    // Find the parent clickable element
                    let clickableParent = div;
                    while (clickableParent && clickableParent !== document.body) {
                        if (clickableParent.tagName === 'A' || 
                            clickableParent.tagName === 'BUTTON' || 
                            clickableParent.hasAttribute('wire:click') || 
                            clickableParent.hasAttribute('onclick')) {
                            console.log('Found Microsoft sign-in clickable parent:', clickableParent.tagName, clickableParent.className);
                            clickableParent.scrollIntoView();
                            clickableParent.click();
                            return true;
                        }
                        clickableParent = clickableParent.parentElement;
                    }
                }
            }
            
            // Final fallback: try XPath as backup
            console.log('Text search failed, trying XPath backup...');
            const xpathBackup = '/html/body/div[6]/div/main/div/div/div[2]/div/div/div/div[2]/div[3]/div/a';
            const button = document.evaluate(xpathBackup, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
            if (button && button instanceof HTMLElement) {
                console.log('Found Microsoft sign-in button via XPath backup');
                button.scrollIntoView();
                button.click();
                return true;
            }
            
            return false;
        });

        if (clicked) {
            // Now await the navigation that should have been triggered by the click
            await navigationPromiseMicrosoft;
            console.log('Clicked "Sign in with Microsoft" button and navigated to Microsoft sign-in.');
        } else {
            console.error('Could not find the "Sign in with Microsoft" button by text search.');
            throw new Error('Could not find the "Sign in with Microsoft" button using text-based search.');
        }

        // --- Microsoft Sign-in Flow ---
        console.log('Starting Microsoft sign-in flow...');

        // Clicking Add Another Account if present
        console.log('Waiting for "Add another account" button...');
        try {
            await page.waitForSelector('#otherTileText', { visible: true, timeout: 10000 });
            console.log('"Add another account" button is visible.');
            await setTimeout(500); // Small delay before clicking

            const clickedOtherTile = await page.evaluate(() => {
                const button = document.querySelector('#otherTileText');
                if (button && button instanceof HTMLElement) {
                    button.scrollIntoView();
                    button.click();
                    return true;
                }
                return false;
            });

            if (clickedOtherTile) {
                console.log('Successfully clicked "Add another account" button.');
            } else {
                console.error('Could not find or click the "Add another account" button using page.evaluate.');
            }
        } catch (e) {
            console.log(`"Add another account" button (#otherTileText) not found or an error occurred: ${e.message}. This might be expected if it's the first login on a fresh profile.`);
            // Continue, as this button might not always be present (e.g. first sign-in)
        }
        
        // Enter Email
        console.log(`Filling in login form for ${email}...`);
        await page.waitForSelector('input[type="email"]');
        await page.type('input[type="email"]', email);
        await page.click('input[type="submit"]');

        // Enter Password
        console.log('Filling in password...');
        try {
            await setTimeout(4000);
            await page.waitForSelector('input[id="i0118"]', { timeout: 10000 });
            
            // Check if element is attached before typing
            const isAttached = await page.evaluate(() => {
                const elem = document.querySelector('input[id="i0118"]');
                return elem?.isConnected;
            });
            
            if (isAttached) {
                await page.type('input[id="i0118"]', password);
                await page.click('input[type="submit"]');
            } else {
                console.log('Password field was detached, trying alternate approach');
                // Try with a more generic selector or wait for navigation
                await page.waitForSelector('input[type="password"]', { timeout: 5000 });
                await page.type('input[type="password"]', password);
                await page.click('input[type="submit"]');
            }
        } catch (error) {
            console.log(`Error during password entry: ${error.message}`);
            // Log error but continue trying
        }

        // Accept Permissions And OR Stay Signed in - but handle case when not present
        try {
            // Wait a short time for the button to potentially appear
            await page.waitForSelector('input[type="submit"]', { timeout: 5000 });
            await page.click('input[type="submit"]');
            console.log('Accepted Permissions And OR Stay Signed in');
        } catch (error) {
            console.log('No confirmation button found, likely already signed in');
        }

        // 4. Check for successful redirect back to ActionHero
        console.log('Waiting for redirect back to ActionHero success page...');
        // Use a more specific check for the success URL pattern
        await page.waitForFunction(() => window.location.href.includes('/sender-emails?success=1'), { timeout: 15000 });
        console.log(`Successfully connected ${email} via ActionHero.`);

        // Mark as successful in the log file
        saveSuccessfulAccount(email);

        await page.close();
        return true; // Indicate success

    } catch (error) {
        console.error(`Failed to process account ${email}: ${error.message}`);
        
        // Save to failed accounts log
        saveFailedAccount(email, error.message);
        
        // Close the page gracefully
        if (page) {
            try { await page.close(); } catch (closeError) { /* Ignore page close errors on failure */ }
        }
        return false; // Indicate failure
    }
}

(async () => {
    let browser; // Declare browser variable outside try block for closing in finally
    try {
        // Read all accounts from CSV first
        let accounts = []; // Use let instead of const so it's accessible in finally block
        let emailDomain = null; // Store the email domain for window title
        console.log(`Reading accounts from ${csvFile}...`);
        await new Promise((resolve, reject) => {
            fs.createReadStream(csvFile)
                .pipe(csvParser())
                .on('data', (row) => {
                    // Support multiple CSV column name variations
                    const email = row.email || row['User principal name'];
                    const displayName = row.DisplayName || row['Display Name'];
                    const rowPassword = row.password; // Individual password from CSV (optional)
                    
                    // Use CSV password if available, otherwise use universal password
                    const password = rowPassword && rowPassword.trim() !== '' ? rowPassword : universalInboxPassword;
                    
                    if (email && displayName) {
                        accounts.push({ email, password, displayName });
                        
                        // Extract domain from first email for window title
                        if (!emailDomain && email.includes('@')) {
                            emailDomain = email.split('@')[1];
                            console.log(`Setting window title to domain: ${emailDomain}`);
                            process.title = emailDomain;
                        }
                    } else {
                         console.warn(`Skipping row due to missing data: Email=${email ? 'OK' : 'Missing'}, DisplayName=${displayName ? 'OK' : 'Missing'}`);
                    }
                })
                .on('end', () => {
                    console.log(`CSV file successfully processed. Found ${accounts.length} valid accounts.`);
                    resolve();
                })
                .on('error', (err) => {
                     console.error("Error reading CSV file:", err);
                     reject(err);
                 });
        });

        if (accounts.length === 0) {
            console.error("No valid accounts found in the CSV file. Exiting.");
            process.exit(1);
        }

        // Load list of successful accounts for this domain
        const successfulAccounts = loadSuccessfulAccounts();
        console.log(`Loaded ${Object.keys(successfulAccounts).length} previously successful accounts from log for ${sequencerDomain}.`);

        // Filter out already successful accounts
        const accountsToProcess = accounts.filter(account => !successfulAccounts[account.email]);
        console.log(`Processing ${accountsToProcess.length} new accounts out of ${accounts.length} total for ${sequencerDomain}.`);

        if (accountsToProcess.length === 0) {
            console.log(`All accounts from the CSV are already marked as successful for ${sequencerDomain}. Exiting.`);
            process.exit(0);
        }

        // Execute command to launch AdsPower profile
        console.log(`Launching AdsPower profile: ${profileId}...`);
        // Ensure no double slashes in URL construction
        const apiBaseUrl = ADSPOWER_API_URL.endsWith('/') ? ADSPOWER_API_URL.slice(0, -1) : ADSPOWER_API_URL;
        const curlOutput = execSync(`curl -s "${apiBaseUrl}/api/v1/browser/start?user_id=${profileId}&launch_args=%5B%22--headless%22%2C%22--disable-gpu%22%5D"`).toString();
        console.log(`AdsPower API raw response: ${curlOutput}`);
        
        let parsedOutput;
        try {
            parsedOutput = JSON.parse(curlOutput);
        } catch (parseError) {
            console.error(`Failed to parse AdsPower API response as JSON: ${parseError.message}`);
            console.error(`Raw response was: ${curlOutput}`);
            throw new Error(`AdsPower API returned invalid JSON. Check if AdsPower is running and the API URL is correct: ${ADSPOWER_API_URL}`);
        }

        if (!parsedOutput.data || !parsedOutput.data.debug_port || !parsedOutput.data.ws || !parsedOutput.data.ws.puppeteer) {
             throw new Error(`Failed to start AdsPower profile or parse response: ${JSON.stringify(parsedOutput)}`);
        }

        // Extract debugging port from the AdsPower response
        const debugPort = parsedOutput.data.debug_port;
        const wsEndpoint = `ws://127.0.0.1:${debugPort}/devtools/browser/${parsedOutput.data.ws.puppeteer.split('/').pop()}`;
        console.log(`Connecting to browser via endpoint: ${wsEndpoint}`);

        // Connect to Puppeteer
        browser = await puppeteer.connect({
            browserWSEndpoint: wsEndpoint,
            defaultViewport: null // Use page-specific viewport settings
        });
        console.log('Successfully connected to browser.');

        // Initial check for login status before starting account processing
        console.log('Performing initial login status check...');
        const initialPage = await browser.newPage();
        try {
            await initialPage.goto(START_URL, { waitUntil: 'domcontentloaded' });
            const initialReLoginNeeded = await handleSequencerReLogin(initialPage);
            if (initialReLoginNeeded) {
                console.log('Initial re-login completed successfully.');
            } else {
                console.log('Already logged in, proceeding with account processing.');
            }
        } catch (error) {
            console.log(`Initial login check failed: ${error.message}. Continuing anyway...`);
        } finally {
            await initialPage.close();
        }

        // Keep track of failed accounts for potential retry
        const failedAccounts = [];

        // Process each account
        let currentAccount = 0;
        for (const account of accountsToProcess) {
            currentAccount++;
            console.log(`\n[${currentAccount}/${accountsToProcess.length}] Processing: ${account.email}`);
            
            const success = await processAccount(browser, account);
            if (!success) {
                failedAccounts.push(account);
                console.log(`Account ${account.email} failed, adding to retry list.`);
                 // Optional: Add a delay between accounts, especially after a failure
                 await setTimeout(2000);
            } else {
                 // Optional: Short delay between successful accounts
                 await setTimeout(1000);
            }
        }

        // Retry failed accounts (optional, can be enabled/disabled)
        const RETRY_FAILED = true; // Set to false to disable retries
        if (RETRY_FAILED && failedAccounts.length > 0) {
            console.log(`\n----- Retrying ${failedAccounts.length} failed accounts -----\n`);
            await setTimeout(5000); // Wait a bit before starting retries

            // Create a new list for accounts that fail *again*
            const stillFailingAccounts = [];

            for (const account of failedAccounts) {
                 console.log(`Retrying account: ${account.email} (Name: ${account.displayName})`);
                 const success = await processAccount(browser, account); // Retry the process
                 if (!success) {
                     console.error(`Account ${account.email} failed again after retry.`);
                     stillFailingAccounts.push(account.email); // Log only email for final summary
                 }
                 await setTimeout(2000); // Delay between retries
            }

             if (stillFailingAccounts.length > 0) {
                 console.log("\n----- Accounts that failed even after retry -----");
                 for (const email of stillFailingAccounts) {
                     console.log(`- ${email}`);
                 }
                 console.log("------------------------------------------------");
             } else {
                 console.log("\n----- All initially failed accounts succeeded on retry -----");
             }

        } else if (failedAccounts.length > 0) {
             console.log(`\n----- Skipped retry for ${failedAccounts.length} failed accounts -----`);
             for (const acc of failedAccounts) {
                 console.log(`- ${acc.email}`);
             }
             console.log("------------------------------------------------");
        }

    } catch (error) {
        console.error('\n----- A critical error occurred in the main process -----');
        console.error(error);

    } finally {
         // Ensure the browser is closed even if errors occur
         if (browser) {
             console.log("\nClosing browser connection...");
             try {
                await browser.close();
                console.log("Browser closed successfully.");
             } catch(closeError) {
                 console.error("Error closing browser:", closeError.message);
             }
         }

         // Final Summary
         console.log("\n----- Script Finished: Summary -----");
         const finalSuccessfulAccounts = loadSuccessfulAccounts();
         const totalAttempted = accounts.length; // All accounts from CSV
         const totalSuccessful = Object.keys(finalSuccessfulAccounts).length;

         console.log(`- Domain: ${sequencerDomain}`);
         console.log(`- Total accounts in CSV: ${totalAttempted}`);
         console.log(`- Total successful accounts (logged): ${totalSuccessful}`);
         
         // Provide a list of emails assumed failed (not in success log)
         const failedEmails = accounts.filter(acc => !finalSuccessfulAccounts[acc.email]).map(acc => acc.email);
         console.log(`- Total failed accounts: ${failedEmails.length}`);
         if (failedEmails.length > 0) {
             console.log("  Failed emails:", failedEmails.join(', '));
         }
         console.log("------------------------------------");
    }
})().catch(err => {
     // This catch block handles errors thrown synchronously before the async IIFE runs
     // or unhandled rejections within the IIFE not caught by the inner try/catch/finally
     console.error('Unhandled error in top-level promise chain:', err);
     process.exit(1); // Exit with error code for unhandled top-level errors
}); 